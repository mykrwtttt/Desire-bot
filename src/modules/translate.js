import {
  needsTranslation, translateToEnglish, buildTranslatedPayload, buildReplyHeader,
} from '../lib/translate.js';

// #chat auto-translate: non-English / mixed messages are deleted and
// reposted through a webhook with the same username + avatar, original
// first and the English translation in an accent embed below it. Pure
// English is ignored. Loop guard: index.js already drops bot/webhook msgs.
//
// Reliability for fast chat:
// - onMessage never blocks the module chain; jobs queue per channel.
// - Translation starts immediately (parallel, cached + deduped in lib),
//   but reposts go out in arrival order so conversation order is kept.
// - A small semaphore caps concurrent translation API calls (min load).
// - Reply context is preserved as a header with a jump link (webhooks
//   cannot send a native reply reference); if the replied-to message was
//   itself translated, the link points at its replacement.
// - Mentions ping again (users + roles from the original, plus the reply
//   target), @everyone/@here never do.
// - Original is deleted only after the repost lands; if deleting the
//   original fails, the repost is removed instead of duplicating.
const hookPromises = new Map(); // channelId -> Promise<webhook|null>
const chains = new Map(); // channelId -> Promise (send order)
const seen = new Set(); // messageIds already queued (dedupe)
const replacements = new Map(); // originalId -> { id, url, authorId, snippet }
const MAX_TRACKED = 1000;

let translator = translateToEnglish;
export const _setTranslatorForTest = (fn) => { translator = fn || translateToEnglish; };
let active = 0;
const waiters = [];
async function limited(fn) {
  if (active >= 4) await new Promise(r => waiters.push(r));
  active++;
  try { return await fn(); }
  finally { active--; waiters.shift()?.(); }
}

function webhookFor(channel, client) {
  if (!hookPromises.has(channel.id)) {
    hookPromises.set(channel.id, (async () => {
      const existing = await channel.fetchWebhooks().catch(() => null);
      let hook = existing?.find(w => w.owner?.id === client.user.id && w.name === 'Desire Translate')
        || existing?.find(w => w.owner?.id === client.user.id && w.token);
      if (!hook) {
        hook = await channel.createWebhook({ name: 'Desire Translate', reason: 'auto-translate repost' })
          .catch(() => null);
      }
      if (!hook) hookPromises.delete(channel.id); // retry next message
      return hook;
    })());
  }
  return hookPromises.get(channel.id);
}

function track(map, key, value) {
  map.set(key, value);
  if (map.size > MAX_TRACKED) map.delete(map.keys().next().value);
}

async function replyContext(msg) {
  const refId = msg.reference?.messageId;
  if (!refId) return { header: '', pingUserId: null };
  const replaced = replacements.get(refId);
  if (replaced) {
    return {
      header: buildReplyHeader(replaced),
      pingUserId: replaced.authorId && replaced.authorId !== msg.author.id ? replaced.authorId : null,
    };
  }
  const ref = await msg.fetchReference().catch(() => null);
  if (!ref) return { header: '', pingUserId: null };
  return {
    header: buildReplyHeader({
      authorId: ref.author.id, authorName: ref.author.username,
      snippet: ref.content, url: ref.url,
    }),
    pingUserId: ref.author.id !== msg.author.id ? ref.author.id : null,
  };
}

async function process(msg, ctx, translationPromise) {
  let translation = await translationPromise.catch(() => null);
  if (!translation) translation = await limited(() => translator(msg.content)).catch(() => null); // one retry, never cooldown-skip
  if (!translation) seen.delete(msg.id);
  if (!translation || translation.trim().toLowerCase() === msg.content.trim().toLowerCase()) return;
  const hook = await webhookFor(msg.channel, ctx.client).catch(() => null);
  if (!hook) return; // no webhook permission: leave original alone
  const { header, pingUserId } = await replyContext(msg);
  const userIds = new Set([...msg.mentions.users.keys()]);
  if (pingUserId) userIds.add(pingUserId);
  userIds.delete(msg.author.id);
  const payload = {
    ...buildTranslatedPayload(msg.content, translation, {
      replyHeader: header,
      mentionTokens: [...[...msg.mentions.users.keys()].filter(id => id !== msg.author.id).map(id => `<@${id}>`),
        ...[...msg.mentions.roles.keys()].map(id => `<@&${id}>`)],
    }),
    username: (msg.member?.displayName || msg.author.username).slice(0, 80),
    avatarURL: msg.author.displayAvatarURL(),
    files: [...msg.attachments.values()].map(a => ({ attachment: a.url, name: a.name || undefined })),
    allowedMentions: { users: [...userIds], roles: [...msg.mentions.roles.keys()] },
  };
  let sent = await hook.send(payload).catch(() => null);
  if (!sent) { // stale webhook (deleted/rotated): refetch once and retry
    hookPromises.delete(msg.channel.id);
    const fresh = await webhookFor(msg.channel, ctx.client).catch(() => null);
    if (fresh && fresh.id !== hook.id) sent = await fresh.send(payload).catch(() => null);
    if (!sent) return; // repost failed: keep original
    await finish(msg, fresh, sent);
    return;
  }
  await finish(msg, hook, sent);
}

async function finish(msg, hook, sent) {
  track(replacements, msg.id, {
    id: sent.id, url: sent.url, authorId: msg.author.id, snippet: msg.content,
  });
  const deleted = await msg.delete().then(() => true).catch(() => false);
  if (!deleted) { // never leave both copies up
    replacements.delete(msg.id);
    await hook.deleteMessage(sent.id).catch(() => {});
  }
}

export default {
  name: 'translate',
  onMessage(msg, ctx) {
    if (msg.author.bot || msg.webhookId || !msg.guild) return true;
    if (msg.channel.id !== ctx.channelId(msg.guild, 'chat')) return true;
    const context = Boolean(msg.reference?.messageId || msg.mentions?.users?.size || msg.mentions?.roles?.size);
    if (!msg.content?.trim() || !needsTranslation(msg.content, { context })) return true;
    if (msg.stickers?.size || msg.poll) return true; // cannot repost faithfully
    if (seen.has(msg.id)) return true;
    seen.add(msg.id);
    if (seen.size > MAX_TRACKED) seen.delete(seen.values().next().value);
    // Start translating now (parallel + cached), send in arrival order.
    const translationPromise = limited(() => translator(msg.content));
    const prev = chains.get(msg.channel.id) || Promise.resolve();
    const job = prev.then(() => Promise.race([
      process(msg, ctx, translationPromise),
      new Promise(r => setTimeout(r, 45_000)),
    ])).catch(() => {});
    chains.set(msg.channel.id, job);
    return true;
  },
};
