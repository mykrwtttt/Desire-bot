import { Events } from 'discord.js';
import { checkContent, isFlooding, contentKey } from '../lib/automod.js';
import { DeleteScheduler, AutomodLogBatcher, formatAutomodLogGroup }
  from '../lib/automodQueue.js';
import { logger } from '../lib/logger.js';
import { cardPayload } from '../lib/cardReply.js';

// Automod/security: ANY member link anywhere (#promotion removed),
// mention spam, flood, repeats, scams. Caps allowed. Staff exempt.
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
      if (result.ok && reasons.includes('link not allowed'))
        void linkNotice(ctx, msg.member, msg.channel).catch(() => {});
      if (!result.ok)
        logger.warn('automod', `delete failed after ${result.attempts} attempts`,
          result.error?.message || 'unknown error');
      debugSummary();
    },
  });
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
    desc: `${ctx.SEP}\n\n» Links are not allowed in Desire. Your message was removed.\n\n${ctx.SEP}` });
  const dm = await member.send(payload).then(() => true).catch(() => false);
  if (!dm && channel?.isTextBased()) {
    const note = await channel.send(payload).catch(() => null);
    if (note) setTimeout(() => note.delete().catch(() => {}), 10_000);
  }
}

export default {
  name: 'automod',
  register(ctx) {
    // Edit bypass: post clean, edit in an invite — check edits too.
    ctx.client.on(Events.MessageUpdate, (_old, msg) => {
      try {
        if (!msg.guild || msg.author?.bot || msg.webhookId ||
            !ctx.isEnabled('automod')) return;
        const started = performance.now();
        const reasons = checkContent(msg.content, '');
        deleteScheduler.recordDetection(performance.now() - started);
        if (reasons.length && !ctx.isStaff(msg.member))
          queueDelete(ctx, msg, reasons, { edited: true });
      } catch {}
    });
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
    const linkOkKeys = ['help', 'partner', 'resources', 'advice'];
    const channelKey = linkOkKeys.find(k => {
      const id = ctx.channelId?.(msg.guild, k);
      return id && (id === msg.channel.id || id === msg.channel.parentId);
    }) || '';
    const reasons = checkContent(msg.content, '', { channelKey });
    if (st.mentions.length > 9 && mentionCount > 0 &&
        !reasons.some(r => r.startsWith('mention spam')))
      reasons.push('mention spam (repeated mentions)');
    // Progress is photo/video only (da, 2026-12-31): text-only
    // messages are deleted and the member gets a simple DM.
    const progId = ctx.channelId?.(msg.guild, 'progress');
    const atts = [...(msg.attachments?.values?.() || [])];
    const hasMedia = atts.some(a => /^(image|video)\//.test(a.contentType || '') ||
      /\.(png|jpe?g|webp|gif|mp4|mov|webm)$/i.test(a.name || ''));
    if (progId && msg.channel.id === progId && !hasMedia) {
      queueDelete(ctx, msg, ['progress is photo/video only']);
      msg.author.send('Sending messages in #progress is not allowed. That channel is only for progress photos and videos.').catch(() => {});
      return false;
    }
    if (isFlooding(st.times, now)) reasons.push('message flood');
    if (st.dup >= 2) reasons.push('repeated same message');
    deleteScheduler.recordDetection(performance.now() - started);
    if (reasons.length && !isStaff(msg.member)) {
      queueDelete(ctx, msg, reasons);
      return false;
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
