import { Events } from 'discord.js';
import { checkContent, isFlooding, contentKey } from '../lib/automod.js';
import { DeleteScheduler, AutomodLogBatcher, formatAutomodLogGroup }
  from '../lib/automodQueue.js';
import { logger } from '../lib/logger.js';
import { cardPayload } from '../lib/cardReply.js';
import {
  promotionCheck, recordPromotion, recordPromotionViolation,
  rebuildPromotionFromHistory, formatPromotionWait, promotionGate,
  isPromotionThreadStarter, markPromotionThreadStarter,
} from '../lib/promotion.js';

// Automod/security: ANY member link outside #promotion, mention
// spam, flood, repeats, scams. Caps allowed. Staff exempt.
// #promotion: links allowed, one member post every 24 hours (bot-enforced,
// persisted; Discord slowmode alone caps at 6 hours).
//
// Speed rule: detection is synchronous and delete is scheduled FIRST.
// Mod-log and member notice happen after, batched/cooldown-limited, so
// a spam burst can never queue behind log/DM API calls or be ignored
// because an earlier delete/log is still in flight.
const recent = new Map(); // userId -> {times:[], lastKey, dup}
let recentCleanupAt = 0;
const deleteScheduler = new DeleteScheduler();
let logBatcher = null;
let lastDebugSummaryAt = 0;

function batcherFor(ctx) {
  if (!logBatcher) {
    logBatcher = new AutomodLogBatcher({
      send: async (group) => {
        const first = group[0];
        await first.ctx.log(first.guild, 'automod flag',
          formatAutomodLogGroup(group), 'mod');
      },
    });
  }
  return logBatcher;
}

function debugSummary() {
  const now = Date.now();
  if (now - lastDebugSummaryAt < 10_000) return;
  lastDebugSummaryAt = now;
  const st = deleteScheduler.stats();
  logger.debug('automod',
    `deleted ${st.deleted} gone ${st.gone} failed ${st.failed} ` +
    `retries ${st.retries} pending ${st.pending} active ${st.active} ` +
    `avg-detect ${st.avgDetectionMs.toFixed(3)}ms ` +
    `max-detect ${st.detectionMaxMs.toFixed(3)}ms ` +
    `avg-schedule ${st.avgScheduleMs.toFixed(3)}ms`);
}

// Schedule a delete without awaiting it. Returns immediately so the
// message chain stops (flagged) while deletes run in parallel.
function queueDelete(ctx, msg, reasons, { edited = false } = {}) {
  ctx.automodDeletes?.mark(msg.id);
  const entry = {
    ctx, guild: msg.guild, guildId: msg.guild?.id || '',
    channelId: msg.channel.id, memberTag: msg.author.tag,
    reasons, content: msg.content || '', edited,
  };
  void deleteScheduler.enqueue({
    id: msg.id,
    channelId: msg.channel.id,
    delete: () => msg.delete(),
    onDone: (result) => {
      batcherFor(ctx).add(entry);
      if (result.ok && reasons.includes('link outside #promotion'))
        void linkNotice(ctx, msg.member, msg.channel).catch(() => {});
      if (!result.ok)
        logger.warn('automod', `delete failed after ${result.attempts} attempts`,
          result.error?.message || 'unknown error');
      debugSummary();
    },
  });
}

// Only #promotion identity matters to automod; one cached id lookup
// instead of scanning every known channel on every message.
const isPromotionChannel = (ctx, channel) => {
  if (!channel?.guild) return false;
  const id = ctx.channelId(channel.guild, 'promotion');
  return !!id && (channel.id === id || channel.parentId === id);
};

async function promotionNotice(ctx, member, channel, remainingMs) {
  const text = `One post every 24 hours in #promotion. ` +
    `You can post again in ${formatPromotionWait(remainingMs)}. ` +
    `Editing your first post is fine.`;
  const payload = cardPayload(ctx, { title: 'promotion cooldown',
    desc: `${ctx.SEP}\n\n» ${text}\n\n${ctx.SEP}` });
  const dm = await member?.send(payload).then(() => true).catch(() => false);
  if (!dm && channel?.isTextBased()) {
    const note = await channel.send(payload).catch(() => null);
    if (note) setTimeout(() => note.delete().catch(() => {}), 10_000);
  }
}

const linkNoticeAt = new Map(); // userId -> last notice ts (anti-spam)
async function linkNotice(ctx, member, channel) {
  if (!member) return;
  const now = Date.now();
  if (now - (linkNoticeAt.get(member.id) || 0) < 60_000) return;
  linkNoticeAt.set(member.id, now);
  if (linkNoticeAt.size > 500)
    for (const [k, v] of linkNoticeAt) if (now - v > 300_000) linkNoticeAt.delete(k);
  const payload = cardPayload(ctx, { title: 'links',
    desc: `${ctx.SEP}\n\n» Links are allowed only in #promotion. Your message was removed.\n\n${ctx.SEP}` });
  const dm = await member.send(payload).then(() => true).catch(() => false);
  if (!dm && channel?.isTextBased()) {
    const note = await channel.send(payload).catch(() => null);
    if (note) setTimeout(() => note.delete().catch(() => {}), 10_000);
  }
}

// Fresh-alt promotion gate notice (audit 115).
async function promotionGateNotice(ctx, member, channel, retryAfterMs) {
  const text = `Promotion opens once your account is 7 days old and you have been in Desire for a day. You can post in #promotion in ${formatPromotionWait(retryAfterMs)}.`;
  const payload = cardPayload(ctx, { title: 'promotion',
    desc: `${ctx.SEP}\n\n» ${text}\n\n${ctx.SEP}` });
  const dm = await member?.send(payload).then(() => true).catch(() => false);
  if (!dm && channel?.isTextBased()) {
    const note = await channel.send(payload).catch(() => null);
    if (note) setTimeout(() => note.delete().catch(() => {}), 10_000);
  }
}
async function handlePromotionViolation(ctx, member, channel, remainingMs, what) {
  const db = ctx.getDb();
  const { violations, shouldLog } =
    recordPromotionViolation(db, member.id, Date.now());
  ctx.save();
  await promotionNotice(ctx, member, channel, remainingMs);
  if (shouldLog)
    await ctx.log(member.guild, 'promotion cooldown abuse',
      `» **Member:** ${member.user.tag}\n\n» **Channel:** <#${channel.id}>\n\n` +
      `» **Action:** ${what} deleted inside the 24 hour cooldown\n\n` +
      `» **Extra attempts:** ${violations}`, 'mod');
}

export default {
  name: 'automod',
  register(ctx) {
    // Catch-up: if promotion data was lost, rebuild the last 24 hours
    // from channel + active thread history. Never downgrades saved data.
    ctx.client.once(Events.ClientReady, () => {
      setTimeout(async () => {
        try {
          const guild = ctx.client.guilds.cache.get(ctx.config.guildId);
          const ch = guild && ctx.channelOf(guild, 'promotion');
          if (!ch?.isTextBased()) return;
          const hist = await ch.messages.fetch({ limit: 100 }).catch(() => null);
          const messages = hist ? [...hist.values()] : [];
          const active = await ch.threads?.fetchActive().catch(() => null);
          for (const thread of active?.threads.values() ?? [])
            if (thread.ownerId) messages.push({
              id: thread.id, authorId: thread.ownerId,
              createdTimestamp: thread.createdTimestamp });
          if (rebuildPromotionFromHistory(ctx.getDb(), messages)) ctx.save();
        } catch (e) { logger.error('promotion-catch-up', 'promotion catch-up', e.message); }
      }, 12_000);
    });
    // Edit bypass: post clean, edit in an invite — check edits too.
    // Editing the first #promotion post is allowed (no cooldown check).
    ctx.client.on(Events.MessageUpdate, (_old, msg) => {
      try {
        if (!msg.guild || msg.author?.bot || msg.webhookId ||
            !ctx.isEnabled('automod')) return;
        const started = performance.now();
        const reasons = checkContent(msg.content, '',
          { channelKey: isPromotionChannel(ctx, msg.channel) ? 'promotion' : '' });
        deleteScheduler.recordDetection(performance.now() - started);
        if (reasons.length && !ctx.isStaff(msg.member))
          queueDelete(ctx, msg, reasons, { edited: true });
      } catch {}
    });
  },
  async onThreadCreate(thread, ctx) {
    if (!thread.guild || !isPromotionChannel(ctx, thread)) return;
    const owner = thread.ownerId
      ? await thread.guild.members.fetch(thread.ownerId).catch(() => null) : null;
    if (!owner || owner.user.bot || ctx.isStaff(owner)) return;
    const gate = promotionGate(owner, thread.createdTimestamp || Date.now());
    if (!gate.ok) {
      void deleteScheduler.enqueue({
        id: thread.id, channelId: thread.id,
        delete: () => thread.delete('Promotion: account/member too new'),
      });
      void promotionGateNotice(ctx, owner, thread, gate.retryAfterMs)
        .catch(() => {});
      return;
    }
    const db = ctx.getDb();
    const check = promotionCheck(db, owner.id, thread.createdTimestamp || Date.now());
    if (!check.allowed) {
      void deleteScheduler.enqueue({
        id: thread.id, channelId: thread.id,
        delete: () => thread.delete('Promotion: one post every 24 hours'),
      });
      void handlePromotionViolation(ctx, owner, thread,
        check.remainingMs, 'thread').catch(() => {});
      return;
    }
    recordPromotion(db, owner.id, thread.createdTimestamp || Date.now(), '',
      { threadId: thread.id, threadStarterUsed: false });
    ctx.save();
  },
  async onMessage(msg, ctx) {
    const { isStaff } = ctx;
    const started = performance.now();
    const now = Date.now();
    const st = recent.get(msg.author.id) ?? { times: [], lastKey: '', dup: 0 };
    st.times.push(now);
    while (st.times.length && now - st.times[0] >= 10_000) st.times.shift();
    if (st.times.length > 32) st.times.splice(0, st.times.length - 32);
    const key = contentKey(msg.content);
    // Repeat spam only inside a short window: the same short
    // message weeks apart is normal conversation.
    st.dup = key && key === st.lastKey && now - (st.lastKeyAt || 0) < 120_000
      ? st.dup + 1 : 0;
    st.lastKey = key; st.lastKeyAt = now;
    recent.set(msg.author.id, st);
    // Amortised cleanup: at most once a minute, never per message.
    if (recent.size > 500 && now - recentCleanupAt > 60_000) {
      recentCleanupAt = now;
      for (const [k, v] of recent)
        if (now - (v.times.at(-1) || 0) > 60_000) recent.delete(k);
    }
    // Mention drip: 3 mentions per message, repeated, is still
    // mention spam — count mentions across a 60s window.
    const mentionCount = (msg.content.match(/<@[!&]?\d+>/g) || []).length;
    st.mentions = (st.mentions || []).filter(t => now - t < 60_000);
    for (let i = 0; i < mentionCount; i++) st.mentions.push(now);
    const promotion = isPromotionChannel(ctx, msg.channel);
    const reasons = checkContent(msg.content, '',
      { channelKey: promotion ? 'promotion' : '' });
    if (st.mentions.length > 9 && mentionCount > 0 &&
        !reasons.some(r => r.startsWith('mention spam')))
      reasons.push('mention spam (repeated mentions)');
    if (isFlooding(st.times, now)) reasons.push('message flood');
    if (st.dup >= 2) reasons.push('repeated same message');
    deleteScheduler.recordDetection(performance.now() - started);
    if (reasons.length && !isStaff(msg.member)) {
      queueDelete(ctx, msg, reasons);
      return false;
    }
    // #promotion 24-hour cooldown, after automod so a deleted scam post
    // does not burn the member's one post. Reactions are untouched.
    if (promotion && !isStaff(msg.member)) {
      const gate = promotionGate(msg.member, msg.createdTimestamp || now);
      if (!gate.ok) {
        ctx.automodDeletes?.mark(msg.id);
        void deleteScheduler.enqueue({
          id: msg.id, channelId: msg.channel.id,
          delete: () => msg.delete(),
        });
        void promotionGateNotice(ctx, msg.member, msg.channel,
          gate.retryAfterMs).catch(() => {});
        return false;
      }
      const db = ctx.getDb();
      if (isPromotionThreadStarter(db, msg.author.id, msg.channel.id)) {
        markPromotionThreadStarter(db, msg.author.id, msg.id); ctx.save();
        return true;
      }
      const check = promotionCheck(db, msg.author.id, msg.createdTimestamp || now);
      if (!check.allowed) {
        ctx.automodDeletes?.mark(msg.id);
        void deleteScheduler.enqueue({
          id: msg.id, channelId: msg.channel.id,
          delete: () => msg.delete(),
        });
        void handlePromotionViolation(ctx, msg.member, msg.channel,
          check.remainingMs, 'message').catch(() => {});
        return false;
      }
      recordPromotion(db, msg.author.id, msg.createdTimestamp || now, msg.id,
        { threadId: '', threadStarterUsed: false });
      ctx.save();
    }
    return true; // false = stop later modules (message deleted)
  },
};

// Test hooks: burst simulations drive the real module/scheduler.
export const __automodTest = {
  deleteScheduler,
  get logBatcher() { return logBatcher; },
  recent,
  reset() {
    deleteScheduler.reset();
    logBatcher?.reset();
    recent.clear();
    linkNoticeAt.clear();
    recentCleanupAt = 0;
    lastDebugSummaryAt = 0;
  },
};
