import { Events } from 'discord.js';
import { xpGain, canGainXp, levelFromXp, levelProgress, xpForLevel, LEVEL_REWARDS, rewardSync } from '../lib/xp.js';
import { progressBar, pct, UI_BUTTONS, actionButton, rankLines } from '../lib/ui.js';
import { isMeaningful, contentHash, dailyCap } from '../lib/anticheat.js';
import { istDateString } from '../lib/social.js';
import { logger } from '../lib/logger.js';

// XP levels continuing from Lurkr, NOT scratch: on boot, members holding
// lvl 5 / lvl 10 / mod(lvl 25) roles are seeded to that level's XP if
// their record is below it. Existing higher XP is never downgraded.
// Level-ups in #lvl, role rewards, /level /rank /leaderboard.
const REWARDS = LEVEL_REWARDS;

// Make held reward roles exactly match the member's level: grant earned
// (lvl 5 / lvl 10, with their permissions), remove unearned. Failures
// are logged to #bot-logs, never swallowed — a silent catch hid why
// /xp add gave no role (e.g. bot role below the reward role).
export async function syncRewardRoles(member, level, ctx, { remove = true } = {}) {
  if (!member) return { added: [], removed: [], failed: [] };
  const roleByKey = {};
  const held = [];
  for (const [, key] of REWARDS) {
    const r = ctx.roleOf(member.guild, key);
    if (r) { roleByKey[key] = r; if (member.roles.cache.has(r.id)) held.push(key); }
  }
  const plan = rewardSync(level, held);
  const added = [], removed = [], failed = [];
  for (const key of plan.add) {
    const r = roleByKey[key]; if (!r) continue;
    try { await member.roles.add(r, `level ${level} reward`); added.push(r.name); }
    catch (e) { failed.push(`add @${r.name}: ${e.message}`); }
  }
  for (const key of remove ? plan.remove : []) {
    const r = roleByKey[key]; if (!r) continue;
    try { await member.roles.remove(r, 'level below reward'); removed.push(r.name); }
    catch (e) { failed.push(`remove @${r.name}: ${e.message}`); }
  }
  if (failed.length)
    await ctx.log(member.guild, 'level role sync failed',
      `» **Member:** ${member.user.tag} · level ${level}\n\n» ${failed.join('\n\n» ')}\n\n» Check the Desire bot role sits above the lvl 5 / lvl 10 roles.`, 'bot').catch(() => {});
  return { added, removed, failed };
}

async function seedFromRoles(guild, ctx) {
  await guild.members.fetch().catch(() => {});
  let seeded = 0;
  for (const member of guild.members.cache.values()) {
    if (member.user.bot) continue;
    let roleLevel = 0;
    for (const [lvl, key] of REWARDS) {
      const r = ctx.roleOf(guild, key);
      if (r && member.roles.cache.has(r.id)) roleLevel = Math.max(roleLevel, lvl);
    }
    const rec = ctx.user(member.id);
    const floor = xpForLevel(roleLevel);
    if (roleLevel && rec.xp < floor) { rec.xp = floor; rec.seededFromRole = roleLevel; seeded++; }
    // Sync reward roles to their (seeded/existing) level on boot.
    await syncRewardRoles(member, levelFromXp(rec.xp), ctx);
  }
  if (seeded) {
    ctx.save();
    await ctx.log(guild, 'levels seeded from roles',
      `» ${seeded} member(s) continued from their Lurkr level roles — nobody restarted from zero.`);
  }
  logger.info('levels', `seeded ${seeded} member(s) from level roles`);
}
function rankOf(db, id) {
  const sorted = Object.entries(db.users)
    .map(([uid, r]) => ({ uid, xp: r.xp || 0 }))
    .sort((a, b) => b.xp - a.xp);
  const i = sorted.findIndex(x => x.uid === id);
  return { position: i >= 0 ? i + 1 : sorted.length + 1, total: Math.max(sorted.length, 1), sorted };
}
export default {
  name: 'levels',
  commands: ['rank', 'leaderboard', 'xp', 'setlevel'],
  register(ctx) {
    ctx.client.once(Events.ClientReady, (c) => {
      setTimeout(async () => {
        const guild = c.guilds.cache.get(ctx.config.guildId);
        if (guild && ctx.isEnabled('levels'))
          await seedFromRoles(guild, ctx).catch(e => logger.error('level-seed', 'level seed', e.message));
      }, 6_000); // seed before catch-up role sync (40s)
    });
  },
  async onMessage(msg, ctx) {
    const { config, user, save, embed, SEP, roleOf, channelOf, channelId } = ctx;
    const rec = user(msg.author.id), now = Date.now();
    if (msg.webhookId || msg.system || msg.content.startsWith('!')) return true;
    const inChan = (key) => { const id = channelId(msg.guild, key);
      return msg.channel.id === id || msg.channel.parentId === id; };
    const excluded = config.xpExcludeIds.includes(msg.channel.id) ||
      config.xpExcludeIds.includes(msg.channel.parentId) ||
      inChan('lvl') || inChan('cmds') || inChan('bump');
    if (excluded || !canGainXp(rec.lastXpAt, now, config.xpCooldownSec * 1000)) return true;
    if (!isMeaningful(msg.content, { minWords: 2, hasAttachment: (msg.attachments?.size||0)>0, allowAttachment: inChan('progress') })) return true;
    const hash = contentHash(msg.content);
    if (hash && hash === rec.lastXpHash) return true; // repeat-message farming
    if (!dailyCap(rec, 'xpDay', istDateString(), 40)) return true; // ~40 gains/day cap
    rec.lastXpHash = hash;
    const before = levelFromXp(rec.xp);
    rec.xp += xpGain(Math.random, config.xpMin, config.xpMax); rec.lastXpAt = now; save();
    const after = levelFromXp(rec.xp);
    if (after > before) {
      const { added } = await syncRewardRoles(msg.member, after, ctx);
      const p = levelProgress(rec.xp);
      const ch = channelOf(msg.guild, 'lvl');
      if (ch?.isTextBased()) await ch.send({ allowedMentions: { parse: [], users: [msg.author.id] },
        content: `${msg.author}`,
        embeds: [embed('level up',
          `${SEP}\n\n**${msg.author.username}** reached **level ${after}**\n\n${SEP}\n\n` +
          `${progressBar(p.intoLevel, p.intoLevel + p.neededForNext)} ${pct(p.intoLevel, p.intoLevel + p.neededForNext)}%\n\n` +
          `» ${p.xp} XP total · ${p.neededForNext} XP to level ${after + 1}\n\n` +
          (added.length ? `» New role unlocked: **@${added.join(', @')}**\n\n` : '') +
          `» keep going. get a little better every day.\n\n${SEP}`,
          { thumbnail: msg.author.displayAvatarURL() })],
        components: ctx.buttons ? ctx.buttons([
          actionButton(UI_BUTTONS.profile(msg.author.id), 'Profile'),
          actionButton(UI_BUTTONS.leaderboard, 'Leaderboard')]) : [],
      }).catch(() => {});
    }
    return true;
  },
  async onCommand(interaction, ctx) {
    const db = ctx.getDb();
    if (interaction.commandName === 'xp' || interaction.commandName === 'setlevel') {
      const isAdmin = ctx.canUse ? ctx.canUse(interaction.commandName, interaction.member)
        : ctx.isAdmin ? ctx.isAdmin(interaction.member)
        : ctx.isOwner(interaction.member) ||
          interaction.member.permissions?.has?.('Administrator');
      if (!isAdmin)
        return interaction.reply({ allowedMentions: { parse: [] }, ephemeral: true, embeds: [ctx.embed('admin only', 'Only admins can change XP or levels.')] });
      const target = interaction.options.getUser('user', true);
      const rec = ctx.user(target.id); const before = rec.xp || 0;
      if (interaction.commandName === 'setlevel') rec.xp = xpForLevel(interaction.options.getInteger('level', true));
      else {
        const amt = interaction.options.getInteger('amount', true), sub = interaction.options.getSubcommand();
        rec.xp = sub === 'add' ? before + amt : sub === 'remove' ? Math.max(0, before - amt) : amt;
      }
      ctx.save();
      const member = await interaction.guild.members.fetch(target.id).catch(() => null);
      const sync = await syncRewardRoles(member, levelFromXp(rec.xp), ctx);
      await ctx.log(interaction.guild, 'XP changed by admin',
        `» **Member:** ${target.tag}\n\n» **XP:** ${before} → ${rec.xp} · level ${levelFromXp(rec.xp)}\n\n» **By:** ${interaction.user.tag}` +
        (sync.added.length ? `\n\n» roles added: @${sync.added.join(', @')}` : '') +
        (sync.removed.length ? `\n\n» roles removed: @${sync.removed.join(', @')}` : ''), 'mod');
      return interaction.reply({ allowedMentions: { parse: [] }, embeds: [ctx.embed('XP updated',
        `**${target.username}** is now **level ${levelFromXp(rec.xp)}**\n\n${ctx.SEP}\n\n» XP: ${before} → **${rec.xp}**` +
        (sync.added.length ? `\n\n» Role unlocked: **@${sync.added.join(', @')}**` : '') +
        (sync.removed.length ? `\n\n» Role removed: @${sync.removed.join(', @')}` : '') +
        (sync.failed.length ? `\n\n» Role change failed — see #bot-logs.` : ''),
        { thumbnail: target.displayAvatarURL() })] });
    }
    if (interaction.commandName === 'leaderboard') {
      const { sorted, position } = rankOf(db, interaction.user.id);
      const rows = await Promise.all(sorted.slice(0, 10).map(async (x) => {
        const u = ctx.client.users.cache.get(x.uid) || await ctx.client.users.fetch(x.uid).catch(() => null);
        return `${u ? u.username : 'member'} — lvl ${levelFromXp(x.xp)} · ${x.xp} XP`;
      }));
      return interaction.reply({ allowedMentions: { parse: [] },
        embeds: [ctx.embed('leaderboard',
          `${ctx.SEP}\n\n${rows.length ? rankLines(rows) : 'No XP yet. Chat to start levelling up.'}` +
          `\n\n${ctx.SEP}\n\n» your position: #${position}`)],
        components: ctx.buttons ? ctx.buttons([
          actionButton(UI_BUTTONS.profile(interaction.user.id), 'My profile'),
          actionButton(UI_BUTTONS.streak(interaction.user.id), 'My streak')]) : [] });
    }
    const target = interaction.options.getUser('user') || interaction.user;
    const p = levelProgress(db.users[target.id]?.xp || 0); // read-only lookup
    const { position, total } = rankOf(db, target.id);
    const span = p.intoLevel + p.neededForNext;
    return interaction.reply({ allowedMentions: { parse: [] },
      embeds: [ctx.embed(`${target.username} · level ${p.level}`,
        `${ctx.SEP}\n\n${progressBar(p.intoLevel, span)} ${pct(p.intoLevel, span)}%\n\n${ctx.SEP}\n\n` +
        `» **Rank:** #${position} of ${total}\n\n` +
        `» **XP:** ${p.xp} total\n\n` +
        `» **Next level:** ${p.neededForNext} XP to level ${p.level + 1}\n\n${ctx.SEP}`,
        { thumbnail: target.displayAvatarURL() })],
      components: ctx.buttons ? ctx.buttons([
        actionButton(UI_BUTTONS.profile(target.id), 'Profile'),
        actionButton(UI_BUTTONS.streak(target.id), 'Streak'),
        actionButton(UI_BUTTONS.leaderboard, 'Leaderboard')]) : [] });
  },
};
