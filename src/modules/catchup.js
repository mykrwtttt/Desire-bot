import { Events } from 'discord.js';
import { FORUMS, HELPER_ROLE, SUPPORTER_BUMPS, isBumpSuccess } from '../lib/forum.js';
import { missedJoins, mergeHelperCounts, mergeStreak, unseenBumps } from '../lib/catchup.js';
import { syncMemberRole, grantAutoRoles } from '../lib/autorole.js';
import { syncRewardRoles } from './levels.js';
import { levelFromXp } from '../lib/xp.js';
import { isMeaningful } from '../lib/anticheat.js';
import { istDateString } from '../lib/social.js';
import { welcomeApi } from './welcome.js';

// Offline catch-up: bot offline gaya, phir online aaya -> jo kaam miss
// hua woh khud kar le. Runs once on boot (after bootsetup/levels/
// supporter/forum/sticky/daily have had their turn) and reconciles from
// server history: @member + level roles, helper counts/roles, DISBOARD
// bump supporter count, streaks, missed-join welcomes. Forum timers,
// stickies and daily already reconcile on boot in their own modules
// (forum sweep, sticky repost, daily history guard). Everything here
// is idempotent: max-merges + seen-id lists, never duplicates.
// A 5-minute heartbeat records lastSeenAt while online, so "missed
// joins" = joined after the bot was last alive, not after last boot.
let running = false;

async function grantAnnounced(member, key, ctx, why) {
  const r = ctx.roleOf(member.guild, key);
  if (!r || member.roles.cache.has(r.id)) return false;
  if (!await member.roles.add(r, why).then(() => true).catch(() => false)) return false;
  const lvl = ctx.channelOf(member.guild, 'lvl');
  if (lvl?.isTextBased()) await lvl.send({ content: `${member}`,
    embeds: [ctx.embed('role earned',
      `**${member.user.username}** earned the **${r.name}** role\n\n${ctx.SEP}\n\n» ${why}\n\nThank you for helping Desire grow.`,
      { thumbnail: member.user.displayAvatarURL() })] }).catch(() => {});
  await ctx.log(member.guild, 'role earned', `» ${member.user.tag} · ${r.name} · ${why}`, 'mod');
  return true;
}

async function forumThreads(ctx, guild, key) {
  const forum = ctx.channelOf(guild, key);
  if (!forum?.threads) return [];
  const active = await forum.threads.fetchActive().catch(() => null);
  const archived = await forum.threads.fetchArchived({ limit: 50 }).catch(() => null);
  return [...(active?.threads.values() ?? []), ...(archived?.threads.values() ?? [])];
}

async function reconcile(ctx) {
  if (running) return;
  running = true;
  const done = [], errors = [];
  const step = async (label, fn) => {
    try { const note = await fn(); if (note) done.push(note); }
    catch (e) { errors.push(`${label}: ${e.message}`); }
  };
  try {
    const guild = ctx.client.guilds.cache.get(ctx.config.guildId) || ctx.client.guilds.cache.first();
    if (!guild) return;
    const db = ctx.getDb(); db.catchup ??= {}; db.catchup.welcomed ??= [];
    await guild.members.fetch().catch(() => {});
    const humans = [...guild.members.cache.values()].filter(m => !m.user.bot);

    // 1. Autoroles: @member for everyone + level reward roles by XP.
    await step('member roles', async () => {
      const res = await syncMemberRole(humans, ctx.roleOf);
      return res.granted ? `@member to ${res.granted}` : null;
    });
    await step('level roles', async () => {
      let n = 0;
      for (const m of humans) {
        const { added } = await syncRewardRoles(m, levelFromXp(ctx.user(m.id).xp || 0), ctx);
        n += added.length;
      }
      return n ? `${n} level role(s) synced` : null;
    });

    // 2. Missed joins while offline: autorole + the same welcome.
    await step('missed joins', async () => {
      const missed = missedJoins(humans, db.catchup.lastSeenAt, db.catchup.welcomed);
      for (const m of missed) {
        await grantAutoRoles(m, ctx.roleOf);
        await welcomeApi.send(m);
        db.catchup.welcomed = [...db.catchup.welcomed.slice(-499), m.id];
        await ctx.log(guild, 'member joined (catch-up)',
          `» ${m.user.tag} (${m.id}) joined while the bot was offline\n» ${guild.memberCount} members now`, 'join');
      }
      if (missed.length) ctx.save();
      return missed.length ? `${missed.length} missed join(s) welcomed` : null;
    });

    // 3. Helper counts + streak dates from forum/progress history.
    const helperScan = {};   // userId -> {forum: count}
    const streakDates = {};  // userId -> Set of IST dates
    const addDate = (id, ts) => { (streakDates[id] ??= new Set()).add(istDateString(new Date(ts))); };
    await step('history scan', async () => {
      const progress = ctx.channelOf(guild, 'progress');
      const pmsgs = await progress?.messages?.fetch({ limit: 100 }).catch(() => null);
      for (const m of pmsgs?.values() ?? []) {
        if (m.author.bot || m.webhookId || m.system) continue;
        const hasAtt = (m.attachments?.size || 0) > 0;
        if (isMeaningful(m.content, { minWords: 1, hasAttachment: hasAtt, allowAttachment: true }))
          addDate(m.author.id, m.createdTimestamp);
      }
      for (const f of FORUMS) {
        for (const th of await forumThreads(ctx, guild, f)) {
          const msgs = await th.messages.fetch({ limit: 100 }).catch(() => null);
          for (const m of msgs?.values() ?? []) {
            if (m.author.bot || m.webhookId || m.system) continue;
            // Streak: own-thread replies don't count (same as live).
            const ownReply = th.ownerId === m.author.id && m.id !== th.id;
            if (!ownReply && isMeaningful(m.content, { minWords: 3 }))
              addDate(m.author.id, m.createdTimestamp);
            // Helper: meaningful replies in someone else's thread.
            if (th.ownerId !== m.author.id && isMeaningful(m.content, { minWords: 4 })) {
              const rec = helperScan[m.author.id] ??= {};
              rec[f] = (rec[f] || 0) + 1;
            }
          }
        }
      }
      return null;
    });
    await step('helper roles', async () => {
      let granted = 0;
      for (const [id, scanned] of Object.entries(helperScan)) {
        const rec = ctx.user(id);
        const { earned } = mergeHelperCounts(rec, scanned);
        const member = guild.members.cache.get(id);
        if (!member) continue;
        for (const f of earned)
          if (await grantAnnounced(member, HELPER_ROLE[f], ctx,
            `${rec.forumHelp[f]} helpful replies in #${f}`)) granted++;
      }
      ctx.save();
      return granted ? `${granted} helper role(s) granted` : null;
    });
    await step('streaks', async () => {
      let changed = 0;
      const today = istDateString();
      for (const [id, dates] of Object.entries(streakDates))
        if (mergeStreak(ctx.user(id), [...dates], today).changed) changed++;
      if (changed) ctx.save();
      return changed ? `${changed} streak(s) rebuilt` : null;
    });

    // 4. DISBOARD bumps missed while offline -> supporter at 5.
    await step('bumps', async () => {
      const bumpCh = ctx.channelOf(guild, 'bump');
      const msgs = await bumpCh?.messages?.fetch({ limit: 100 }).catch(() => null);
      if (!msgs) return null;
      db.bumpMsgs ??= [];
      const successes = [...msgs.values()].filter(m =>
        m.author.bot && /disboard/i.test(m.author.username) &&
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
    console.log(`catch-up: ${done.length ? done.join(' · ') : 'nothing missed'}`, errors);
    if (done.length || errors.length)
      await ctx.log(guild, 'offline catch-up',
        `» ${done.length ? done.join('\n» ') : 'nothing missed'}` +
        (errors.length ? `\n» errors: ${errors.join(' · ')}` : ''), 'bot');
  } finally { running = false; }
}

export default {
  name: 'catchup',
  register(ctx) {
    ctx.client.once(Events.ClientReady, () => {
      // After bootsetup/levels/supporter/forum/sticky/daily boot work.
      setTimeout(() => reconcile(ctx).catch(e => console.error('catch-up:', e.message)), 40_000);
      // Heartbeat: while online, lastSeenAt keeps moving.
      setInterval(() => {
        const db = ctx.getDb(); db.catchup ??= {};
        db.catchup.lastSeenAt = Date.now(); ctx.save();
      }, 5 * 60_000).unref?.();
    });
  },
};
