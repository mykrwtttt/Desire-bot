import { Events } from 'discord.js';
import { FORUMS, HELPER_ROLE, SUPPORTER_BUMPS, isBumpSuccess } from '../lib/forum.js';
import { missedJoins, mergeHelperCounts, mergeStreak, unseenBumps, streakFromDates } from '../lib/catchup.js';
import { STREAK_EPOCH, migrateStreakEpoch, hasProgressPhoto } from '../lib/streak.js';
import { syncAllRankRoles, syncRankRoleFor, grantAutoRoles } from '../lib/autorole.js';
import { isMeaningful } from '../lib/anticheat.js';
import { istDateString } from '../lib/social.js';
import { DISBOARD_BOT_ID } from '../lib/moderation.js';
import { welcomeApi } from './welcome.js';
import { logger } from '../lib/logger.js';
import { cardPayload } from '../lib/cardReply.js';
import { getBootCache, isFresh, ensureMembers, planThreadScan,
  storeThreadScan, pruneThreadScans, threadScanTotals, countThreadHelp,
  mergeStreakNewDates, bootStepDone, markBootStepDone,
  newerSnowflake } from '../lib/bootCache.js';

// Offline catch-up: work missed while the bot was offline is
// reconciled when it comes back. Runs once on boot (after
// bootsetup/supporter/forum/sticky have had their turn) from
// server history: rank roles, helper counts/roles, DISBOARD
// bump supporter count, streaks, missed-join welcomes. Forum timers,
// stickies already reconcile on boot in their own module
// (forum sweep, sticky repost). Everything here
// is idempotent: max-merges + seen-id lists, never duplicates.
// A 5-minute heartbeat records lastSeenAt while online, so "missed
// joins" = joined after the bot was last alive, not after last boot.
let running = false;

async function grantAnnounced(member, key, ctx, why) {
  const r = ctx.roleOf(member.guild, key);
  if (!r || member.roles.cache.has(r.id)) return false;
  if (!await member.roles.add(r, why).then(() => true).catch(() => false)) return false;
  const news = ctx.channelOf(member.guild, 'news');
  if (news?.isTextBased()) await news.send(cardPayload(ctx, {
    allowedMentions: { parse: [], users: [member.id] }, content: `${member}`,
    title: 'role earned',
    desc: `${ctx.SEP}\n\n**${member.user.username}** earned the **${r.name}** role\n\n${ctx.SEP}\n\n» ${why}\n\nThank you for helping Desire grow.\n\n${ctx.SEP}` })).catch(() => {});
  await ctx.log(member.guild, 'role earned', `» **Member:** ${member.user.tag}\n\n» **Role:** ${r.name}\n\n» ${why}`, 'mod');
  return true;
}

async function forumThreads(ctx, guild, key) {
  const forum = ctx.channelOf(guild, key);
  if (!forum?.threads) return null;
  const active = await forum.threads.fetchActive().catch(() => null);
  const archived = await forum.threads.fetchArchived({ limit: 50 }).catch(() => null);
  if (!active && !archived) return null; // listing failed: saved scan stays
  return [...(active?.threads.values() ?? []), ...(archived?.threads.values() ?? [])]
    .filter(th => th.ownerId !== ctx.client.user.id)
    .map(th => ({ id: th.id, ownerId: th.ownerId,
      lastMessageId: th.lastMessageId, forum: key, messages: th.messages }));
}

export async function reconcile(ctx, offlineSince = null) {
  if (running) return;
  running = true;
  const done = [], errors = [];
  const step = async (label, fn) => {
    try { const note = await fn(); if (note) done.push(note); }
    catch (e) { errors.push(`${label}: ${e.message}`); }
  };
  try {
    const guild = ctx.client.guilds.cache.get(ctx.config.guildId);
    if (!guild) return;
    const db = ctx.getDb(); db.catchup ??= {}; db.catchup.welcomed ??= [];
    const cache = getBootCache(db);
    // Watermark: when the bot was last alive (heartbeat). Only
    // work newer than this can have been missed. No watermark,
    // a stale/future one, a pending streak migration or a cache
    // older than 7 days all mean the full history scan, as before.
    const migrationPending = db.streakEpochMigrated !== STREAK_EPOCH ||
      db.streakPhotoOnlyMigrated !== '2026-12-29';
    const fullScan = migrationPending || !isFresh(cache.catchupFullAt) ||
      !offlineSince || offlineSince > Date.now() + 5 * 60_000 ||
      Date.now() - offlineSince > 7 * 86_400_000;
    await ensureMembers(guild);
    const humans = [...guild.members.cache.values()].filter(m => !m.user.bot);

    // 1. Rank roles: exactly one per human, matching XP (rank
    // role is the base role; no member role anymore).
    await step('rank roles', async () => {
      // Bootsetup already compared every human's rank role against
      // their XP this boot; redoing the identical comparison here
      // is pure waste. If bootsetup did not run, do it in full.
      if (bootStepDone('rankSync')) return null;
      const res = await syncAllRankRoles(humans,
        (m) => db.users[m.id]?.xp || 0);
      markBootStepDone('rankSync');
      for (const e of res.errors.slice(0, 5)) errors.push(`rank sync ${e}`);
      return res.fixed ? `rank role synced for ${res.fixed}` : null;
    });
    // 2. Missed joins while offline: autorole + the same welcome.
    await step('missed joins', async () => {
      const missed = missedJoins(humans, offlineSince ?? db.catchup.lastSeenAt, db.catchup.welcomed);
      for (const m of missed) {
        await grantAutoRoles(m, ctx.roleOf);
        // Returning member with XP: correct E to their real rank.
        await syncRankRoleFor(m, db.users[m.id]?.xp || 0);
        await welcomeApi.send(m);
        db.catchup.welcomed = [...db.catchup.welcomed.slice(-499), m.id];
        await ctx.log(guild, 'member joined (catch-up)',
          `» **Member:** ${m.user.tag} (${m.id}) joined while the bot was offline\n\n» **Members now:** ${guild.memberCount}`, 'join');
      }
      if (missed.length) ctx.save();
      return missed.length ? `${missed.length} missed join(s) welcomed` : null;
    });

    // 3. Helper counts from forum history; streak dates ONLY from
    // #progress photos (text messages never count).
    const helperScan = {};   // userId -> {forum: count}
    const streakDates = {};  // userId -> Set of IST dates
    const addDate = (id, ts) => { const d = istDateString(new Date(ts)); if (d >= STREAK_EPOCH) (streakDates[id] ??= new Set()).add(d); };
    await step('history scan', async () => {
      const progress = ctx.channelOf(guild, 'progress');
      // Page back up to 500 messages / 8 days: a busy offline
      // day must not push a member's streak photo out of the
      // scan and break their streak.
      let before;
      for (let page = 0; page < 5; page++) {
        const pmsgs = await progress?.messages?.fetch(
          { limit: 100, ...(before ? { before } : {}) }).catch(() => null);
        const list = [...(pmsgs?.values() ?? [])];
        if (!list.length) break;
        for (const m of list) {
          if (m.author.bot || m.webhookId || m.system) continue;
          if (hasProgressPhoto(m)) addDate(m.author.id, m.createdTimestamp);
        }
        before = list.at(-1).id;
        if (list.length < 100 ||
            Date.now() - list.at(-1).createdTimestamp > 8 * 86_400_000)
          break;
        // Incremental: once a page reaches back past the offline
        // watermark, everything older was already counted live.
        if (!fullScan && list.at(-1).createdTimestamp <= offlineSince)
          break;
      }
      const seenThreads = new Set(), listedForums = [], fullForums = [];
      let reusedThreads = 0;
      // Supporter (18s) may have just done the full help/resources
      // recount this boot; redoing it here (40s) is pure waste.
      // Partner still gets its full scan from catch-up.
      const supporterJustFull = isFresh(cache.supporterFullAt, Date.now(), 3_600_000) &&
        cache.supporterFullAt > (cache.catchupFullAt || 0);
      for (const f of FORUMS) {
        const threads = await forumThreads(ctx, guild, f);
        if (!threads) continue;
        listedForums.push(f);
        for (const th of threads) seenThreads.add(th.id);
        const fullForum = fullScan && !(supporterJustFull && f !== 'partner');
        if (fullForum) fullForums.push(f);
        const plan = planThreadScan(cache, threads, { full: fullForum });
        reusedThreads += plan.reuse.length;
        for (const th of plan.fetch) {
          const msgs = await th.messages.fetch({ limit: 100 }).catch(() => null);
          if (!msgs) continue; // keep any saved entry, retry next boot
          storeThreadScan(cache, th,
            countThreadHelp([...msgs.values()], th.ownerId, isMeaningful),
            ctx.client.user.id);
        }
      }
      if (fullForums.length)
        pruneThreadScans(cache, fullForums, seenThreads);
      if (fullScan && listedForums.length === FORUMS.length)
        cache.catchupFullAt = Date.now();
      if (reusedThreads) logger.savedDataUsed();
      Object.assign(helperScan, threadScanTotals(cache).helper);
      return null;
    });
    await step('mentor roles', async () => {
      let granted = 0;
      for (const [id, scanned] of Object.entries(helperScan)) {
        const rec = ctx.user(id);
        const { earned } = mergeHelperCounts(rec, scanned);
        const member = guild.members.cache.get(id);
        if (!member) continue;
        for (const f of earned)
          if (HELPER_ROLE[f] && await grantAnnounced(member, HELPER_ROLE[f], ctx,
            `${rec.forumHelp[f]} helpful replies in #${f}`)) granted++;
      }
      ctx.save();
      return granted ? `${granted} mentor role(s) granted` : null;
    });
    await step('streaks', async () => {
      let changed = 0;
      const today = istDateString();
      // Repair every stored record against the launch epoch first.
      for (const rec of Object.values(db.users))
        if (migrateStreakEpoch(rec, today)) changed++;
      if (db.streakEpochMigrated !== STREAK_EPOCH ||
          db.streakPhotoOnlyMigrated !== '2026-12-29') {
        // One-time authoritative rebuild: pre-fix records may have been
        // earned under old rules / pre-launch history, so recompute from
        // the epoch-filtered #progress scan, allowing downgrades once.
        for (const [id, rec] of Object.entries(db.users)) {
          const dates = streakDates[id] ? [...streakDates[id]] : [];
          const exact = streakFromDates(dates, today);
          if (JSON.stringify(rec.progressStreak || null) !== JSON.stringify(exact)) {
            rec.progressStreak = exact; changed++;
            if (rec.streakNotice?.date === today) delete rec.streakNotice;
          }
        }
        db.streakEpochMigrated = STREAK_EPOCH;
        db.streakPhotoOnlyMigrated = '2026-12-29'; changed++;
      } else if (fullScan) {
        for (const [id, dates] of Object.entries(streakDates))
          if (mergeStreak(ctx.user(id), [...dates], today).changed) changed++;
      } else {
        // Incremental: only dates newer than the stored streak
        // extend it; the stored run/best are never recounted down.
        for (const [id, dates] of Object.entries(streakDates))
          if (mergeStreakNewDates(ctx.user(id), [...dates], today).changed) changed++;
      }
      if (changed) ctx.save();
      return changed ? `${changed} streak(s) rebuilt` : null;
    });

    // 4. DISBOARD bumps missed while offline -> supporter at 5.
    await step('bumps', async () => {
      const bumpCh = ctx.channelOf(guild, 'bump');
      if (!bumpCh?.messages?.fetch) return null;
      // Watermark: only bump-channel messages newer than the last
      // one seen are fetched. No watermark = the old last-100 scan.
      // The seen-id list still dedupes, so nothing counts twice.
      const watermark = /^\d+$/.test(String(cache.bumpLastMsgId || ''))
        ? cache.bumpLastMsgId : null;
      const collected = [];
      if (watermark) {
        let after = watermark;
        for (let page = 0; page < 5; page++) {
          const msgs = await bumpCh.messages.fetch({ limit: 100, after })
            .catch(() => null);
          if (!msgs) break;
          const list = [...msgs.values()];
          if (!list.length) break;
          collected.push(...list);
          after = list.reduce((a, m) => newerSnowflake(a, m.id), after);
          if (list.length < 100) break;
        }
      } else {
        const msgs = await bumpCh.messages.fetch({ limit: 100 }).catch(() => null);
        if (!msgs) return null;
        collected.push(...msgs.values());
      }
      if (collected.length) {
        cache.bumpLastMsgId = collected.reduce(
          (a, m) => newerSnowflake(a, m.id), watermark);
        ctx.save();
      }
      db.bumpMsgs ??= [];
      const successes = collected.filter(m =>
        m.author.id === DISBOARD_BOT_ID &&
        isBumpSuccess([m.content, ...m.embeds.map(e => `${e.title || ''} ${e.description || ''}`)].join(' ')));
      let counted = 0, granted = 0;
      for (const m of unseenBumps(successes, db.bumpMsgs)) {
        const user = m.mentions.users.find(u => !u.bot);
        db.bumpMsgs = [...db.bumpMsgs.slice(-200), m.id];
        if (!user) continue;
        const rec = ctx.user(user.id);
        rec.bumps = (rec.bumps || 0) + 1; counted++;
        const member = guild.members.cache.get(user.id);
        if (member && rec.bumps >= SUPPORTER_BUMPS &&
            await grantAnnounced(member, 'supporter', ctx, `${rec.bumps} bumps for Desire`)) granted++;
      }
      if (counted) ctx.save();
      return counted ? `${counted} missed bump(s) counted${granted ? `, ${granted} supporter role(s)` : ''}` : null;
    });

    db.catchup.lastSeenAt = Date.now();
    ctx.save();
    if (done.length) logger.success('catch-up', `Catch-up finished: ${done.join(', ')}.`);
    else logger.success('catch-up', 'Catch-up finished. Nothing was missed.');
    if (errors.length) logger.error('catch-up', 'Some catch-up work could not be finished.', errors);
    if (done.length || errors.length)
      await ctx.log(guild, 'offline catch-up',
        `» ${done.length ? done.join('\n\n» ') : 'nothing missed'}` +
        (errors.length ? `\n\n» **Errors:** ${errors.join(' · ')}` : ''), 'bot');
  } finally { running = false; }
}

export default {
  name: 'catchup',
  register(ctx) {
    ctx.client.once(Events.ClientReady, () => {
      // Capture the offline watermark before the heartbeat moves it.
      const offlineSince = ctx.getDb().catchup?.lastSeenAt || null;
      // After bootsetup/supporter/forum/sticky boot work.
      setTimeout(() => reconcile(ctx, offlineSince).catch(e => logger.error('catch-up', 'Catch-up could not be finished.', e.message)), 40_000);
      // Heartbeat: while online, lastSeenAt keeps moving.
      setInterval(() => {
        if (!ctx.client.isReady()) return; // disconnected time is offline time
        const db = ctx.getDb(); db.catchup ??= {};
        db.catchup.lastSeenAt = Date.now(); ctx.save();
      }, 5 * 60_000).unref?.();
    });
  },
};
