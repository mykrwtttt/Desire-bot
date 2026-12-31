import { Events } from 'discord.js';
import { bumpSupporter, supporterProgress } from '../lib/supporter.js';
import { mergeSupporterCounts } from '../lib/stateless.js';
import { isMeaningful, contentHash, dailyCap, threadCap, ageGate } from '../lib/anticheat.js';
import { istDateString } from '../lib/social.js';
import { logger } from '../lib/logger.js';
import { getBootCache, isFresh, ensureMembers, planThreadScan,
  storeThreadScan, pruneThreadScans, threadScanTotals,
  countThreadHelp } from '../lib/bootCache.js';
import { supporterCardPng } from '../lib/playerCard.js';
import { withRenderSlot } from '../lib/renderQueue.js';
const threadCounts = new Map();

// Supporter auto-role: 50 help contributions + 3 resources posts.
// Checked on activity AND on boot for everyone.
// Never removes a manually granted supporter role.
const targetOf = (ctx) => ({ helpMessages: ctx.config.supporterHelpTarget, learnPosts: ctx.config.supporterLearnTarget });
// "30 Dec 2026" in IST, for the panel's Supporter-since line.
const sinceText = (iso) => {
  const d = iso ? new Date(`${iso}T00:00:00+05:30`) : new Date();
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata',
    day: 'numeric', month: 'short', year: 'numeric' }).format(d);
};
// Thank-you panel payload (da, 2026-12-30): mention + embed image.
async function supporterPayload(ctx, member, rec, result = null) {
  return {
    allowedMentions: { parse: [], users: [member.id] },
    content: `${member}`,
    embeds: [ctx.embed('', '', { author: false,
      image: 'attachment://supporter.png',
      ...(result ? { footer:
        `Help contributions: ${result.help} · Resources shared: ${result.learn}` }
        : {}) })],
    files: [{ attachment: await withRenderSlot(async () =>
        supporterCardPng({ username: member.user.username,
          since: sinceText(rec.supporterSince) })),
      name: 'supporter.png' }],
  };
}
async function maybeGrant(member, rec, result, ctx, announce = true) {
  const r = ctx.roleOf(member.guild, 'supporter');
  if (!r) return false;
  if (member.roles.cache.has(r.id)) { // manual or earlier grant: keep, mark
    if (!rec.supporterGranted) { rec.supporterGranted = true; ctx.save(); }
    if (!rec.supporterSince && result.done) {
      rec.supporterSince = istDateString(); ctx.save(); }
    return false;
  }
  if (!result.done) return false;
  if (rec.supporterGranted) return false; // staff removed it: stays removed
  if (!await member.roles.add(r, 'supporter: help + resources target complete')
    .then(() => true).catch(() => false)) return false;
  rec.supporterGranted = true;
  rec.supporterSince ??= istDateString(); ctx.save();
  const news = ctx.channelOf(member.guild, 'news');
  if (announce && news?.isTextBased())
    await news.send(await supporterPayload(ctx, member, rec, result))
      .catch(() => {});
  await ctx.log(member.guild, 'supporter earned',
    `» **Member:** ${member.user.tag}\n\n» **Help:** ${result.help} · **Resources:** ${result.learn}`, 'mod');
  return true;
}
export default {
  name: 'supporter',
  commands: [], // automatic only — no /supporter command (da, 2026-12-31)
  register(ctx) {
    ctx.client.once(Events.ClientReady, (c) => {
      setTimeout(async () => {
        const guild = c.guilds.cache.get(ctx.config.guildId);
        if (!guild || !ctx.isEnabled('supporter')) return;
        await ensureMembers(guild);
        // Supporter counts: saved per-thread scan + watermark.
        // Threads whose last message is unchanged since the last
        // scan reuse their saved contribution (no message fetch);
        // new/changed threads are recounted in full, so counts
        // move either way. A full rebuild runs on first boot, on
        // any cache doubt, and at least every 7 days. Totals merge
        // by the existing never-lower rule, so earned counts and
        // the supporter role can never be lost to a re-scan.
        try {
          const cache = getBootCache(ctx.getDb());
          const full = !isFresh(cache.supporterFullAt);
          const seen = new Set(), listed = [];
          let reused = 0, scanned = 0;
          for (const [key, kind] of [['help', 'help'], ['resources', 'learn']]) {
            const forum = ctx.channelOf(guild, key);
            if (!forum?.threads) continue;
            const active = await forum.threads.fetchActive().catch(() => null);
            const archived = await forum.threads.fetchArchived({ limit: 50 }).catch(() => null);
            if (!active && !archived) continue; // listing failed: saved entries stay, retry next boot
            listed.push(key);
            const threads = [...(active?.threads.values() ?? []), ...(archived?.threads.values() ?? [])]
              .filter(th => th.ownerId !== ctx.client.user.id)
              .map(th => ({ id: th.id, ownerId: th.ownerId,
                lastMessageId: th.lastMessageId, forum: key, messages: th.messages }));
            for (const th of threads) seen.add(th.id);
            const plan = planThreadScan(cache, threads, { full });
            reused += plan.reuse.length;
            for (const th of plan.fetch) {
              let help = {};
              if (kind === 'help') {
                const msgs = await th.messages.fetch({ limit: 100 }).catch(() => null);
                if (!msgs) continue; // fetch failed: keep any saved entry, retry next boot
                help = countThreadHelp([...msgs.values()], th.ownerId, isMeaningful);
              }
              scanned++;
              storeThreadScan(cache, th, help, ctx.client.user.id);
            }
          }
          if (full && listed.length) {
            pruneThreadScans(cache, listed, seen);
            if (listed.length === 2) cache.supporterFullAt = Date.now();
          }
          cache.supporterWatermark = Date.now();
          const { supporter: counts } = threadScanTotals(cache);
          for (const [id, c] of Object.entries(counts)) mergeSupporterCounts(ctx.user(id), c);
          ctx.save();
          if (reused && !scanned) logger.savedDataUsed();
          logger.info('supporter', full
            ? `Supporter counts were rebuilt for ${Object.keys(counts).length} members.`
            : `Supporter counts checked: ${scanned} changed post(s) recounted, ${reused} unchanged post(s) loaded from saved data.`);
        } catch (e) { logger.error('supporter-forum-scan', 'Supporter counts could not be rebuilt.', e.message); }
        for (const member of guild.members.cache.values()) {
          if (member.user.bot) continue;
          const rec = ctx.user(member.id);
          await maybeGrant(member, rec, supporterProgress(rec, targetOf(ctx)), ctx, false)
            .catch(() => {});
        }
      }, 18_000);
    });
  },
  async onMessage(msg, ctx) {
    const parentId = msg.channel.parentId || msg.channel.id;
    const helpId = ctx.channelId(msg.guild, 'help');
    if (helpId && parentId === helpId && msg.channel.id !== helpId) {
      if (msg.webhookId || msg.channel.ownerId === msg.author.id) return true; // self-reply farming
      if (!isMeaningful(msg.content, { minWords: 4 })) return true;
      if (!ageGate({ createdTimestamp: msg.author.createdTimestamp,
          joinedTimestamp: msg.member?.joinedTimestamp },
          { minAccountMs: 3 * 86_400_000, minMemberMs: 86_400_000 }).ok)
        return true;
      const rec = ctx.user(msg.author.id);
      const hash = contentHash(msg.content);
      if (hash && hash === rec.lastHelpHash) return true;
      if (!threadCap(threadCounts, `${msg.channel.id}:${msg.author.id}`, 3)) return true;
      if (!dailyCap(rec, 'helpDay', istDateString(), 10)) return true;
      rec.lastHelpHash = hash;
      await maybeGrant(msg.member, rec, bumpSupporter(rec, 'help', targetOf(ctx)), ctx); ctx.save();
    }
    return true;
  },
  async onThreadCreate(thread, ctx) {
    if (!thread.ownerId || thread.ownerId === ctx.client.user.id) return;
    const kind = thread.parentId === ctx.channelId(thread.guild, 'resources') ? 'learn'
      : thread.parentId === ctx.channelId(thread.guild, 'help') ? 'help' : null;
    if (!kind) return;
    const member = await thread.guild.members.fetch(thread.ownerId).catch(() => null);
    if (!member || member.user.bot) return;
    const rec = ctx.user(member.id);
    const titleHash = contentHash(thread.name);
    if (kind === 'learn') { // delete-repost / spam resources threads
      if (titleHash && titleHash === rec.lastLearnHash) return;
      if (!dailyCap(rec, 'learnDay', istDateString(), 1)) return;
      rec.lastLearnHash = titleHash;
    }
    if (kind === 'help') return; // asking for help is not a help contribution
    await maybeGrant(member, rec, bumpSupporter(rec, kind, targetOf(ctx)), ctx); ctx.save();
  },
};
