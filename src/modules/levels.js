import { Events } from 'discord.js';
import { xpGain, canGainXp, levelFromXp, levelProgress, xpForLevel, xpToNextLevel, LEVEL_REWARDS, rewardSync, isProgressXpPost, XP_DAILY_GAIN_CAP, applyProgressXp, progressXpCapped } from '../lib/xp.js';
import { progressBar, pct, UI_BUTTONS, actionButton, rankLines } from '../lib/ui.js';
import { contentHash, dailyCap } from '../lib/anticheat.js';
import { syncRankRole } from './game.js';
import { announceRankUp, rankUpCardFor } from './ranks.js';
import { RANKS, rankForLevel } from '../lib/game.js';
import { istDateString } from '../lib/social.js';
import { logger } from '../lib/logger.js';
import { leaderboardPayload, reuseHeader } from '../lib/systemPages.js';
import { cardPayload } from '../lib/cardReply.js';
import { infoCardPng } from '../lib/playerCard.js';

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
    // Seed ONCE (Lurkr migration): a later penalty/admin drop
    // below the floor must never be undone on restart.
    if (roleLevel && rec.xp < floor && !rec.seededFromRole &&
        !rec.levelSeeded) {
      rec.xp = floor; rec.seededFromRole = roleLevel;
      rec.levelSeeded = true; seeded++;
    }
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
// One admin XP change, everything dependent synced: reward roles
// (lvl 5/10), rank role, nickname rank, rank-up announcement, log.
export async function applyXpChange(interaction, ctx, target, newXp) {
  const rec = ctx.user(target.id); const before = rec.xp || 0;
  rec.xp = Math.min(xpForLevel(200), Math.max(0, Math.floor(newXp)));
  if (rec.seededFromRole && rec.xp < xpForLevel(rec.seededFromRole))
    delete rec.seededFromRole; // boot seeding must not undo the admin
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
    `» **Member:** ${target.tag}\n\n» **XP:** ${before} → ${rec.xp} · level ${levelFromXp(rec.xp)} · Rank ${rankAfter}\n\n» **By:** ${interaction.user.tag}` +
    (sync.added.length ? `\n\n» roles added: @${sync.added.join(', @')}` : '') +
    (sync.removed.length ? `\n\n» roles removed: @${sync.removed.join(', @')}` : ''), 'mod');
  return { before, xp: rec.xp, level: levelFromXp(rec.xp), sync, rankBefore, rankAfter };
}

// /level reset-all: everyone back to level 0 / Rank E. XP zeroed for
// every stored user and every guild member; lvl 5/10 reward roles
// removed, rank role set to E, nickname set to "name [E Rank]"
// (owner nickname cannot be changed by a bot — expected, silent).
// Streaks, coins, quests and guilds are NOT touched.
export async function resetAllLevels(guild, ctx, byTag = '') {
  const db = ctx.getDb();
  for (const rec of Object.values(db.users || {})) {
    rec.xp = 0; delete rec.seededFromRole; rec.lastXpHash = null;
    delete rec.progressLevelUpDay; delete rec.xpDay; rec.lastXpAt = 0;
  }
  const members = await guild.members.fetch().catch(() => guild.members.cache);
  const list = [...members.values()].filter(m => !m.user.bot);
  for (const m of list) {
    const rec = ctx.user(m.id);
    rec.xp = 0; delete rec.seededFromRole; rec.lastXpHash = null;
    delete rec.progressLevelUpDay; delete rec.xpDay; rec.lastXpAt = 0;
  }
  ctx.save();
  let rolesRemoved = 0, failed = 0;
  for (const m of list) {
    const sync = await syncRewardRoles(m, 0, ctx);
    rolesRemoved += sync.removed.length; failed += sync.failed.length;
    await syncRankRole(m, ctx).catch(() => { failed++; });
  }
  await ctx.log(guild, 'all levels reset',
    `» **Members reset:** ${list.length} · level 0 · Rank E\n\n» **Reward roles removed:** ${rolesRemoved}` +
    (failed ? `\n\n» **Role changes failed:** ${failed} — see #bot-logs.` : '') +
    (byTag ? `\n\n» **By:** ${byTag}` : ''), 'mod').catch(() => {});
  return { members: list.length, rolesRemoved, failed };
}

// /level test data: sample filled card, no real XP/role change.
export function testRankData(currentLevel = 0, rankChoice = null) {
  const curIdx = RANKS.findIndex(([, r]) => r === rankForLevel(currentLevel));
  const idx = rankChoice
    ? Math.max(0, RANKS.findIndex(([, r]) => r === rankChoice))
    : Math.min(RANKS.length - 1, curIdx + 1);
  const [level, rank] = RANKS[idx];
  // Halfway through the level, so the test bar shows a real fill.
  return { oldRank: idx > 0 ? RANKS[idx - 1][1] : rank, rank, level,
    xp: xpForLevel(level) + Math.floor(xpToNextLevel(level) / 2) };
}

export default {
  name: 'levels',
  commands: ['leaderboard', 'xp', 'setlevel', 'level'],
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
    const now = Date.now();
    // Read-only until a real progress photo: chat must not
    // create empty records that fill the leaderboard.
    let rec = ctx.getDb?.().users?.[msg.author.id] || {};
    if (msg.webhookId || msg.system || msg.content.startsWith('!')) return true;
    const inChan = (key) => { const id = channelId(msg.guild, key);
      return !!id && (msg.channel.id === id || msg.channel.parentId === id); };
    // Progress photos only: chat/intro/help/resources/partner/quest
    // text and text-only or video/file progress posts give no XP.
    const attachments = [...(msg.attachments?.values?.() || [])];
    if (!isProgressXpPost({ inProgress: inChan('progress'), attachments })) return true;
    // Already levelled up from a progress photo today (IST): no more
    // progress XP today. Checked first so it burns no cooldown/cap;
    // the streak module still counts the photo.
    if (progressXpCapped(rec, istDateString())) {
      // Tell them once a day instead of silent no-XP.
      if (rec.xpCapNoticeDay !== istDateString() && rec.xp !== undefined) {
        rec.xpCapNoticeDay = istDateString(); save();
        await msg.reply({ allowedMentions: { parse: [] },
          content: 'You already levelled up from a progress photo today, so progress photos give no more XP today. Your streak still counts, and quest XP still pays.' })
          .catch(() => {});
      }
      return true;
    }
    const noticeOnce = async (key, text) => {
      if (rec[key] === istDateString() || rec.xp === undefined) return;
      rec[key] = istDateString(); save();
      await msg.reply({ allowedMentions: { parse: [] }, content: text })
        .catch(() => {});
    };
    if (!canGainXp(rec.lastXpAt, now, config.xpCooldownSec * 1000)) {
      const wait = Math.max(1, Math.ceil(
        (config.xpCooldownSec * 1000 - (now - (rec.lastXpAt || 0))) / 1000));
      await noticeOnce('xpCooldownNoticeDay',
        `Progress XP has a ${config.xpCooldownSec}-second cooldown — about ${wait}s left. Your streak and quest proof still count.`);
      return true;
    }
    // Dedup on the photo itself, never the caption: same photo
    // + new caption is still a repost.
    const hash = attachments.map(a => `${a.name || ''}:${a.size || ''}`).join(',');
    if (hash && hash === rec.lastXpHash) {
      await noticeOnce('xpDupNoticeDay',
        'That photo was already counted for progress XP. A new photo of new work earns XP again.');
      return true;
    }
    rec = user(msg.author.id);
    if (!dailyCap(rec, 'xpDay', istDateString(), XP_DAILY_GAIN_CAP)) {
      await noticeOnce('xpDailyCapNoticeDay',
        "You have reached today's progress XP limit. Your streak and quest XP still count.");
      return true;
    }
    rec.lastXpHash = hash;
    const gain = applyProgressXp(rec, istDateString(),
      xpGain(Math.random, config.xpMin, config.xpMax));
    const before = gain.levelBefore, after = gain.level;
    rec.lastXpAt = now; save();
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
        files: [{ attachment: infoCardPng({ title: 'level up',
          lines: [`${msg.author.username} reached level ${after}`,
            `${p.xp} XP total · ${p.neededForNext} XP to level ${after + 1}`,
            ...(newRank ? [`New hunter rank: Rank ${newRank}`] : []),
            'Keep going. Get a little better every day.'] }),
          name: 'level-up.png' }],
        embeds: [embed('level up',
          `${SEP}\n\n**${msg.author.username}** reached **level ${after}**\n\n${SEP}\n\n` +
          `${progressBar(p.intoLevel, p.intoLevel + p.neededForNext)} ${pct(p.intoLevel, p.intoLevel + p.neededForNext)}%\n\n` +
          `» ${p.xp} XP total · ${p.neededForNext} XP to level ${after + 1}\n\n` +
          (added.length ? `» New role unlocked: **@${added.join(', @')}**\n\n` : '') +
          (newRank ? `» New hunter rank: **Rank ${newRank}**\n\n` : '') +
          `» Progress photos give no more XP today — one progress level-up per day. Quests still pay XP, and your streak still counts.\n\n` +
          `» keep going. get a little better every day.\n\n${SEP}`,
          { thumbnail: msg.author.displayAvatarURL(),
            image: 'attachment://level-up.png' })],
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
    if (['xp', 'setlevel', 'level'].includes(interaction.commandName)) {
      const isAdmin = ctx.canUse ? ctx.canUse(interaction.commandName, interaction.member)
        : ctx.isAdmin ? ctx.isAdmin(interaction.member)
        : ctx.isOwner(interaction.member) ||
          interaction.member.permissions?.has?.('Administrator');
      if (!isAdmin)
        return interaction.reply(cardPayload(ctx, { flags: 64, title: 'admin only', desc: 'Only admins can change XP or levels.' }));
      const sub = interaction.options.getSubcommand?.(false) || null;
      // /level reset-all — everyone to level 0 / Rank E, synced.
      if (interaction.commandName === 'level' && sub === 'reset-all') {
        if (!interaction.options.getBoolean('confirm', true))
          return interaction.reply(cardPayload(ctx, { flags: 64, title: 'not reset',
            desc: 'Nothing was reset. Run `/level reset-all confirm:true` to reset everyone to level 0 / Rank E.' }));
        await interaction.deferReply({ flags: 64 });
        const r = await resetAllLevels(interaction.guild, ctx, interaction.user.tag);
        return interaction.editReply(cardPayload(ctx, { edit: true,
          title: 'all levels reset',
          desc: `**${r.members} member(s)** are now **level 0 · Rank E**\n\n${ctx.SEP}\n\n` +
            `» XP reset to 0 for everyone\n\n» Reward roles removed: **${r.rolesRemoved}**\n\n` +
            `» Rank roles + nicknames synced to [E Rank]` +
            (r.failed ? `\n\n» ${r.failed} role change(s) failed — see #bot-logs.` : '') +
            `\n\n» Streaks, coins, quests and guilds were not touched.` }));
      }
      // /level test — sample rank-up card, nothing real changes.
      if (interaction.commandName === 'level' && sub === 'test') {
        const target = interaction.options.getUser('user') || interaction.user;
        const cur = levelFromXp(db.users[target.id]?.xp || 0);
        const data = testRankData(cur, interaction.options.getString('rank'));
        if (interaction.options.getBoolean('post')) {
          const msg = await announceRankUp(interaction.guild, ctx, target, data);
          return interaction.reply(cardPayload(ctx, { flags: 64,
            title: 'rank-up test',
            desc: msg ? `Test card posted in the ranks channel for **${target.username}** (Rank ${data.oldRank} → ${data.rank}). No XP, role or nickname was changed. Delete the test message when done.`
                : 'Could not post in the ranks channel. No XP, role or nickname was changed.' }));
        }
        const card = await rankUpCardFor(target, data);
        return interaction.reply({ allowedMentions: { parse: [] }, flags: 64,
          content: `<@${target.id}>`,
          files: [{ attachment: card, name: 'rank-up.png' }] });
      }
      const target = interaction.options.getUser('user', true);
      const rec = ctx.user(target.id); const before = rec.xp || 0;
      let newXp;
      if (interaction.commandName === 'setlevel' ||
          (interaction.commandName === 'level' && sub === 'set'))
        newXp = xpForLevel(interaction.options.getInteger('level', true));
      else if (interaction.commandName === 'level' && sub === 'reset')
        newXp = 0;
      else if (interaction.commandName === 'level' && (sub === 'add' || sub === 'remove')) {
        const prog = levelProgress(before);
        const delta = interaction.options.getInteger('levels', true);
        const newLevel = Math.max(0, Math.min(200,
          prog.level + (sub === 'add' ? delta : -delta)));
        newXp = xpForLevel(newLevel) + (newLevel > 0 ? prog.intoLevel : 0);
      } else {
        const amt = interaction.options.getInteger('amount', true);
        newXp = sub === 'add' ? before + amt : sub === 'remove' ? Math.max(0, before - amt) : amt;
      }
      const r = await applyXpChange(interaction, ctx, target, newXp);
      return interaction.reply({ allowedMentions: { parse: [] },
        files: [{ attachment: infoCardPng({ title: 'level updated',
          lines: [`${target.username} is now level ${r.level} · Rank ${r.rankAfter}`,
            `XP: ${r.before} to ${r.xp}`, 'Rank role + nickname synced.'] }),
          name: 'level-updated.png' }],
        embeds: [ctx.embed('level updated',
        `**${target.username}** is now **level ${r.level} · Rank ${r.rankAfter}**\n\n${ctx.SEP}\n\n» XP: ${r.before} → **${r.xp}**` +
        (r.sync.added.length ? `\n\n» Role unlocked: **@${r.sync.added.join(', @')}**` : '') +
        (r.sync.removed.length ? `\n\n» Role removed: **@${r.sync.removed.join(', @')}**` : '') +
        `\n\n» Rank role + nickname synced.` +
        (r.sync.failed.length ? `\n\n» Role change failed — see #bot-logs.` : ''),
        { thumbnail: target.displayAvatarURL(),
          image: 'attachment://level-updated.png' })] });
    }
    if (interaction.commandName === 'leaderboard') {
      await interaction.deferReply();
      return interaction.editReply(await leaderboardPayload(ctx, db, interaction.user.id, 0));
    }
    if (interaction.deferReply)
      await interaction.deferReply().catch(() => {});
    const target = interaction.options.getUser('user') || interaction.user;
    const p = levelProgress(db.users[target.id]?.xp || 0); // read-only lookup
    const { position, total } = rankOf(db, target.id);
    const span = p.intoLevel + p.neededForNext;
    return (interaction.deferReply ? interaction.editReply : interaction.reply)
      .call(interaction, { allowedMentions: { parse: [] },
      files: [{ attachment: infoCardPng({ title: `level ${p.level}`,
        lines: [target.username, `Position #${position} of ${total}`,
          `${p.xp} XP total`,
          `${p.neededForNext} XP to level ${p.level + 1}`] }),
        name: 'level.png' }],
      embeds: [ctx.embed(`${target.username} · level ${p.level}`,
        `${ctx.SEP}\n\n${progressBar(p.intoLevel, span)} ${pct(p.intoLevel, span)}%\n\n${ctx.SEP}\n\n` +
        `» **Rank:** #${position} of ${total}\n\n` +
        `» **XP:** ${p.xp} total\n\n` +
        `» **Next level:** ${p.neededForNext} XP to level ${p.level + 1}\n\n${ctx.SEP}`,
        { thumbnail: target.displayAvatarURL(),
          image: 'attachment://level.png' })],
      components: ctx.buttons ? ctx.buttons([
        actionButton(UI_BUTTONS.profile(target.id), 'Profile'),
        actionButton(UI_BUTTONS.streak(target.id), 'Streak'),
        actionButton(UI_BUTTONS.leaderboard, 'Leaderboard')]) : [] });
  },
};
