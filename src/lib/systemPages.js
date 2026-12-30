// Fixed top image + page image below, arrow buttons swap the page.
// Leaderboard: 3 players per page. Shop: 3 items per page, no
// numbering, item icon + info, price where XP sits, purchase button
// changes with the first item on the page. Guild: 3 members per page.
import { headerCardPng, pageCardPng, shopFrameCardPng } from './playerCard.js';
import { actionButton } from './ui.js';
import { SHOP, guildXp, rankForLevel, rankLabel, prestigeSuffix } from './game.js';
import { withRenderSlot } from './renderQueue.js';
import { levelFromXp } from './xp.js';
import { logger } from './logger.js';

export const PAGE_SIZE = 3;
export const pageCount = (n) => Math.max(1, Math.ceil(n / PAGE_SIZE));
export const clampPage = (page, n) =>
  Math.max(0, Math.min(pageCount(n) - 1, Number(page) || 0));

// Header must not reload on a page change (da, 2026-12-29). Keeping
// the header attachment by id still flickered: Discord re-signs the
// attachment URL on every edit, so the web client saw a new image
// source and reloaded it (dark blank, then the header again).
// Fix: the header is an embed image with ONE stable hosted URL from
// the first render on. The header PNG is posted once to the private
// storage channel and its CDN URL is reused verbatim on every edit,
// so the header embed is byte-identical across pages and the client
// keeps the already-loaded image; only page.png below it changes.
// Headers are therefore static text (coins / guild numbers live in
// the page footer). If storage is unreachable, fall back to the old
// attachment header so the command never breaks.
const headerUrlCache = new Map(); // "title|sub" -> hosted CDN url
const headerUrlPending = new Map();
// Signed CDN urls carry an `ex` expiry (hex seconds). Treat a url
// with under 30 minutes left as dead so a long-open message refreshes
// its header once instead of showing a broken image.
export function headerUrlExpired(url, now = Date.now()) {
  const ex = /[?&]ex=([0-9a-f]+)/i.exec(String(url || ''))?.[1];
  return ex ? parseInt(ex, 16) * 1000 < now + 30 * 60 * 1000 : false;
}
const attachmentUrl = (message) => {
  const atts = message?.attachments;
  const list = typeof atts?.values === 'function' ? [...atts.values()]
    : Array.isArray(atts) ? atts : [];
  return list.find(a => a?.name === 'header.png' && a?.url)?.url
    || list.find(a => a?.url)?.url || null;
};
async function hostedHeaderUrl(ctx, title, sub) {
  const key = `${title}|${sub}`;
  const cached = headerUrlCache.get(key);
  if (cached && !headerUrlExpired(cached)) return cached;
  if (headerUrlPending.has(key)) return headerUrlPending.get(key);
  const job = (async () => {
    try {
      const guild = ctx?.client?.guilds?.cache?.get(ctx?.config?.guildId)
        || ctx?.client?.guilds?.cache?.first?.() || null;
      const channel = guild ? ctx.channelOf?.(guild, 'storage') : null;
      if (!channel?.isTextBased?.()) return null;
      const db = ctx.getDb?.();
      if (db) db.headerAssets ??= {};
      const saved = db?.headerAssets?.[key];
      if (saved?.messageId) {
        const msg = await channel.messages.fetch(saved.messageId).catch(() => null);
        const url = attachmentUrl(msg);
        if (url && !headerUrlExpired(url)) {
          headerUrlCache.set(key, url);
          return url;
        }
      }
      const msg = await channel.send({
        allowedMentions: { parse: [] },
        content: `Desire header asset — ${title}`,
        files: [{ attachment: headerCardPng(title, sub), name: 'header.png' }],
      });
      const url = attachmentUrl(msg);
      if (!url) return null;
      if (db) {
        db.headerAssets[key] = { channelId: channel.id, messageId: msg.id };
        ctx.save?.();
      }
      headerUrlCache.set(key, url);
      return url;
    } catch (e) {
      logger.error('header-asset', title, e.message);
      return null;
    }
  })();
  headerUrlPending.set(key, job);
  // Clean up after registering: a job that finishes synchronously
  // (no storage channel) must not leave a resolved null cached.
  job.finally(() => {
    if (headerUrlPending.get(key) === job) headerUrlPending.delete(key);
  });
  return job;
}
// What to keep from the message being paged: the exact header embed
// image url (hosted mode), or for pre-fix / fallback messages the
// header attachment id (old behaviour). An expired hosted url is
// dropped so the payload resolves a fresh one.
export function reuseHeader(message) {
  const url = message?.embeds?.[0]?.image?.url
    || message?.embeds?.[0]?.data?.image?.url;
  if (typeof url === 'string' && url.startsWith('https://')
      && !headerUrlExpired(url)) return { url };
  const atts = message?.attachments;
  const list = typeof atts?.values === 'function' ? [...atts.values()]
    : Array.isArray(atts) ? atts : [];
  const header = list.find(a => a?.name === 'header.png' && a?.id);
  return header ? { id: header.id } : null;
}
async function payload(ctx, opts) {
  // Render cap (audit 128): page/header cards build one at a
  // time per slot, never a burst of buffers at once.
  return withRenderSlot(() => payloadInner(ctx, opts));
}
async function payloadInner(ctx, { title, sub, rows, footer, buttons, reuse = null }) {
  const page = { attachment: pageCardPng({ rows, footer }), name: 'page.png' };
  const headerUrl = reuse?.url
    || (!reuse?.id ? await hostedHeaderUrl(ctx, title, sub) : null);
  if (headerUrl) return {
    allowedMentions: { parse: [] },
    embeds: [
      ctx.embed('', '', { author: false, image: headerUrl }),
      ctx.embed('', '', { author: false, image: 'attachment://page.png' }),
    ],
    // On an edit, drop the old page attachment; the header is not an
    // attachment at all, so nothing about it can reload.
    ...(reuse?.url ? { attachments: [] } : {}),
    files: [page],
    components: ctx.buttons(...buttons),
  };
  if (reuse?.id) return {
    allowedMentions: { parse: [] },
    embeds: [
      ctx.embed('', '', { author: false, image: 'attachment://header.png' }),
      ctx.embed('', '', { author: false, image: 'attachment://page.png' }),
    ],
    attachments: [{ id: reuse.id }],
    files: [page],
    components: ctx.buttons(...buttons),
  };
  return {
    allowedMentions: { parse: [] },
    embeds: [
      ctx.embed('', '', { author: false, image: 'attachment://header.png' }),
      ctx.embed('', '', { author: false, image: 'attachment://page.png' }),
    ],
    files: [
      { attachment: headerCardPng(title, sub), name: 'header.png' },
      page,
    ],
    components: ctx.buttons(...buttons),
  };
}
const arrows = (kind, page, pages) => [
  actionButton(`${kind}:page:${page - 1}`, '◀', 'Secondary', page <= 0),
  actionButton(`${kind}:page:${page}`, `Page ${page + 1} of ${pages}`, 'Secondary', true),
  actionButton(`${kind}:page:${page + 1}`, '▶', 'Secondary', page >= pages - 1),
];

export async function leaderboardPayload(ctx, db, userId, page = 0, { reuseHeader: reuse = null } = {}) {
  const sorted = Object.entries(db.users || {})
    .map(([uid, r]) => ({ uid, xp: Math.max(0, r?.xp || 0) }))
    .filter(x => x.xp > 0)
    .sort((a, b) => b.xp - a.xp || (a.uid < b.uid ? -1 : 1));
  const p = clampPage(page, sorted.length);
  const slice = sorted.slice(p * PAGE_SIZE, p * PAGE_SIZE + PAGE_SIZE);
  // The owner's nickname cannot show their rank (audit 54), so
  // their leaderboard row carries the [Rank] prefix instead.
  const ownerId = ctx.config?.ownerId ||
    ctx.client?.guilds?.cache?.get?.(ctx.config?.guildId)?.ownerId;
  const rows = await Promise.all(slice.map(async (x, i) => {
    const u = ctx.client.users.cache.get(x.uid)
      || await ctx.client.users.fetch(x.uid).catch(() => null);
    const level = levelFromXp(x.xp);
    const rank = rankForLevel(level);
    const prestige = Number(db.users[x.uid]?.game?.card?.prestige) || 0;
    const name = u ? u.username : 'member';
    return { icon: String(p * PAGE_SIZE + i + 1),
      title: x.uid === ownerId
        ? `${name} [${rankLabel(rank, prestige)} Rank]` : name,
      sub: `Level ${level} · Rank ${rankLabel(rank, prestige)}${prestigeSuffix(rank, prestige)}`,
      value: `${x.xp.toLocaleString('en-US')} XP` };
  }));
  const pos = sorted.findIndex(x => x.uid === userId) + 1;
  const pages = pageCount(sorted.length);
  if (!sorted.length)
    return payload(ctx, { title: 'Leaderboard', sub: 'Top players by XP',
      rows: [{ icon: '★', title: 'No XP yet',
        sub: 'Next step: post a progress photo or finish a quest.',
        value: '' }],
      footer: 'Next step: /quest in #cmds', reuse,
      buttons: [arrows('lb', 0, 1)] });
  const jump = [];
  if (pages > 3) {
    jump.push(actionButton('lb:page:0', 'First', 'Secondary', p === 0));
    if (pos) jump.push(actionButton(
      `lb:page:${Math.floor((pos - 1) / PAGE_SIZE)}`,
      'My position', 'Primary'));
    jump.push(actionButton(`lb:page:${pages - 1}`, 'Last',
      'Secondary', p === pages - 1));
  }
  return payload(ctx, { title: 'Leaderboard', sub: 'Top players by XP',
    rows, footer: pos ? `Your position: #${pos} of ${sorted.length}` : 'Post a progress photo or do quests to earn XP.', reuse,
    buttons: jump.length ? [arrows('lb', p, pages), jump]
      : [arrows('lb', p, pages)] });
}

// Shop (da flow, 2026-12-30): one purple-frame card like the
// quest cards, purchase/edit buttons owner-locked under it.
// Owned perks show OWNED and their button edits for free.
export async function shopPayload(ctx, coins, page = 0,
  { ownerId = null, owned = [] } = {}) {
  const p = clampPage(page, SHOP.length);
  const items = SHOP.slice(p * PAGE_SIZE, p * PAGE_SIZE + PAGE_SIZE);
  const suffix = ownerId ? `:${ownerId}` : '';
  return {
    allowedMentions: { parse: [] },
    attachments: [],
    embeds: [ctx.embed('coin shop',
      `🪙 **${coins} coins**\n\nPress a button below, then write your value. Bought once, editing is free in \`/profile edit\`.${SHOP.every(x => x.repeatable || owned.includes(x.id)) ? '\n\nYou own every card perk. Prestige stars keep coins useful.' : ''}`,
      { image: 'attachment://shop.png' })],
    files: [{ attachment: await withRenderSlot(async () =>
        shopFrameCardPng({ coins, items, owned })),
      name: 'shop.png' }],
    components: ctx.buttons(
      items.map(item => actionButton(`shop:buy:${item.id}${suffix}`,
        item.repeatable ? `Buy ${item.name} (${item.price})`
          : owned.includes(item.id) ? `Edit ${item.name} (free)`
          : `Purchase ${item.name}`, 'Primary')),
      arrows('shop', p, pageCount(SHOP.length))),
  };
}

export async function guildPayload(ctx, db, guild, page = 0, { reuseHeader: reuse = null } = {}) {
  const members = guild?.members || [];
  const p = clampPage(page, members.length);
  const slice = members.slice(p * PAGE_SIZE, p * PAGE_SIZE + PAGE_SIZE);
  const ownerId = ctx.config?.ownerId ||
    ctx.client?.guilds?.cache?.get?.(ctx.config?.guildId)?.ownerId;
  const rows = await Promise.all(slice.map(async (id) => {
    const u = ctx.client.users.cache.get(id)
      || await ctx.client.users.fetch(id).catch(() => null);
    const xp = db.users[id]?.xp || 0, level = levelFromXp(xp);
    const rank = rankForLevel(level);
    const prestige = Number(db.users[id]?.game?.card?.prestige) || 0;
    const name = u ? u.username : 'member';
    return { icon: id === guild.leader ? '♛' : '★',
      title: id === ownerId
        ? `${name} [${rankLabel(rank, prestige)} Rank]` : name,
      sub: `${id === guild.leader ? 'Leader · ' : ''}Level ${level} · Rank ${rankLabel(rank, prestige)}${prestigeSuffix(rank, prestige)}`,
      value: `${xp.toLocaleString('en-US')} XP` };
  }));
  // Static sub (hosted once per guild name); live numbers in footer.
  return payload(ctx, { title: guild?.name || 'Guild', sub: 'Level up together.',
    rows, footer: `${members.length} member${members.length === 1 ? '' : 's'} · Guild XP ${guildXp(db, guild).toLocaleString('en-US')}${guild?.waitlist?.length ? ` · ${guild.waitlist.length} waiting` : ''}`, reuse,
    buttons: [arrows('guild', p, pageCount(members.length))] });
}
