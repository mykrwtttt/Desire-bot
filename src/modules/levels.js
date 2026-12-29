import { Events } from 'discord.js';
import { xpGain, canGainXp, levelFromXp, levelProgress, xpForLevel, LEVEL_REWARDS, rewardSync, isProgressXpPost, XP_DAILY_GAIN_CAP } from '../lib/xp.js';
import { progressBar, pct, UI_BUTTONS, actionButton, rankLines } from '../lib/ui.js';
import { contentHash, dailyCap } from '../lib/anticheat.js';
import { syncRankRole } from './game.js';
import { announceRankUp } from './ranks.js';
import { RANKS, rankForLevel } from '../lib/game.js';
import { istDateString } from '../lib/social.js';
import { logger } from '../lib/logger.js';
import { leaderboardPayload, reuseHeader } from '../lib/systemPages.js';

// XP levels continuing from Lurkr, NOT scratch: on boot, members holding
// lvl 5 / lvl 10 / mod(lvl 25) roles are seeded to that level's XP if
// their record is below it. Existing higher XP is never downgraded.
// Level-ups in #lvl, role rewards, /leaderboard. Chat gives NO XP:
// only a photo attachment in #progress earns message XP. Quest
// rewards still give XP + coins; streaks are separate/unchanged.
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
  if (guild.members.cache.size <= 1) await guild.members.fetch().catch(() => {}); // cache first: no rate-limit sync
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
  commands: ['leaderboard', 'xp', 'setlevel'],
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
      return !!id && (msg.channel.id === id || msg.channel.parentId === id); };
    // Progress photos only: chat/intro/help/resources/partner/quest
    // text and text-only or video/file progress posts give no XP.
    const attachments = [...(msg.attachments?.values?.() || [])];
    if (!isProgressXpPost({ inProgress: inChan('progress'), attachments })) return true;
    if (!canGainXp(rec.lastXpAt, now, config.xpCooldownSec * 1000)) return true;
    const hash = contentHash(msg.content) ||
      attachments.map(a => `${a.name || ''}:${a.size || ''}`).join(',');
    if (hash && hash === rec.lastXpHash) return true; // same photo reposted
    if (!dailyCap(rec, 'xpDay', istDateString(), XP_DAILY_GAIN_CAP)) return true;
    rec.lastXpHash = hash;
    const before = levelFromXp(rec.xp);
    rec.xp += xpGain(Math.random, config.xpMin, config.xpMax); rec.lastXpAt = now; save();
    const after = levelFromXp(rec.xp);
    if (after > before) {
      const { added } = await syncRewardRoles(msg.member, after, ctx);
      const newRank = await syncRankRole(msg.member, ctx).catch(() => null);
      // Rank upgrade -> ﹒ranks announcement card (mention + photo).
      const rankBefore = rankForLevel(before), rankAfter = rankForLevel(after);
      if (RANKS.findIndex(([, r]) => r === rankAfter) >
          RANKS.findIndex(([, r]) => r === rankBefore))
        await announceRankUp(msg.guild, ctx, msg.author,
          { oldRank: rankBefore, rank: rankAfter, level: after, xp: rec.xp })
          .catch(() => null);
      const p = levelProgress(rec.xp);
      const ch = channelOf(msg.guild, 'lvl');
      if (ch?.isTextBased()) await ch.send({ allowedMentions: { parse: [], users: [msg.author.id] },
        content: `${msg.author}`,
        embeds: [embed('level up',
          `${SEP}\n\n**${msg.author.username}** reached **level ${after}**\n\n${SEP}\n\n` +
          `${progressBar(p.intoLevel, p.intoLevel + p.neededForNext)} ${pct(p.intoLevel, p.intoLevel + p.neededForNext)}%\n\n` +
          `» ${p.xp} XP total · ${p.neededForNext} XP to level ${after + 1}\n\n` +
          (added.length ? `» New role unlocked: **@${added.join(', @')}**\n\n` : '') +
          (newRank ? `» New hunter rank: **Rank ${newRank}**\n\n` : '') +
          `» keep going. get a little better every day.\n\n${SEP}`,
          { thumbnail: msg.author.displayAvatarURL() })],
        components: ctx.buttons ? ctx.buttons([
          actionButton(UI_BUTTONS.profile(msg.author.id), 'Profile'),
          actionButton(UI_BUTTONS.leaderboard, 'Leaderboard')]) : [],
      }).catch(() => {});
    }
    return true;
  },
  async onButton(interaction, ctx) {
    const m = /^lb:page:(-?\d+)$/.exec(interaction.customId || '');
    if (!m) return false;
    await interaction.deferUpdate();
    await interaction.editReply(
      await leaderboardPayload(ctx, ctx.getDb(), interaction.user.id, Number(m[1]),
        { reuseHeader: reuseHeader(interaction.message) }));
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
        return interaction.reply({ allowedMentions: { parse: [] }, flags: 64, embeds: [ctx.embed('admin only', 'Only admins can change XP or levels.')] });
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
      await syncRankRole(member, ctx).catch(() => null);
      const rankBefore = rankForLevel(levelFromXp(before));
      const rankAfter = rankForLevel(levelFromXp(rec.xp));
      if (RANKS.findIndex(([, r]) => r === rankAfter) >
          RANKS.findIndex(([, r]) => r === rankBefore))
        await announceRankUp(interaction.guild, ctx, target,
          { oldRank: rankBefore, rank: rankAfter,
            level: levelFromXp(rec.xp), xp: rec.xp }).catch(() => null);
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
      await interaction.deferReply();
      return interaction.editReply(await leaderboardPayload(ctx, db, interaction.user.id, 0));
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
