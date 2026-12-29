// Fixed top image + page image below, arrow buttons swap the page.
// Leaderboard: 3 players per page. Shop: 3 items per page, no
// numbering, item icon + info, price where XP sits, purchase button
// changes with the first item on the page. Guild: 3 members per page.
import { headerCardPng, pageCardPng } from './playerCard.js';
import { actionButton } from './ui.js';
import { SHOP, guildXp, rankForLevel } from './game.js';
import { levelFromXp } from './xp.js';

export const PAGE_SIZE = 3;
export const pageCount = (n) => Math.max(1, Math.ceil(n / PAGE_SIZE));
export const clampPage = (page, n) =>
  Math.max(0, Math.min(pageCount(n) - 1, Number(page) || 0));

// Header reuse on page change (da, 2026-12-29): the fixed top image
// must not reload. On an edit, keep the existing header attachment by
// id (embed still attachment://header.png, same file); only page.png is new
// attachment, so only the part below the header changes. First render
// (no reuseHeader) uploads header + page as before.
export function reuseHeader(message) {
  const atts = message?.attachments;
  const list = typeof atts?.values === 'function' ? [...atts.values()]
    : Array.isArray(atts) ? atts : [];
  const header = list.find(a => a?.name === 'header.png' && a?.id && a?.url);
  return header ? { id: header.id, url: header.url } : null;
}
function payload(ctx, { title, sub, rows, footer, buttons, reuse = null }) {
  const page = { attachment: pageCardPng({ rows, footer }), name: 'page.png' };
  if (reuse?.id && reuse?.url) return {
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
    .map(([uid, r]) => ({ uid, xp: r.xp || 0 })).sort((a, b) => b.xp - a.xp);
  const p = clampPage(page, sorted.length);
  const slice = sorted.slice(p * PAGE_SIZE, p * PAGE_SIZE + PAGE_SIZE);
  const rows = await Promise.all(slice.map(async (x, i) => {
    const u = ctx.client.users.cache.get(x.uid)
      || await ctx.client.users.fetch(x.uid).catch(() => null);
    const level = levelFromXp(x.xp);
    return { icon: String(p * PAGE_SIZE + i + 1),
      title: u ? u.username : 'member',
      sub: `Level ${level} · Rank ${rankForLevel(level)}`,
      value: `${x.xp.toLocaleString('en-US')} XP` };
  }));
  const pos = sorted.findIndex(x => x.uid === userId) + 1;
  return payload(ctx, { title: 'Leaderboard', sub: 'Top players by XP',
    rows, footer: pos ? `Your position: #${pos}` : 'Post a progress photo or do quests to earn XP.', reuse,
    buttons: [arrows('lb', p, pageCount(sorted.length))] });
}

export function shopPayload(ctx, coins, page = 0, { reuseHeader: reuse = null } = {}) {
  const p = clampPage(page, SHOP.length);
  const items = SHOP.slice(p * PAGE_SIZE, p * PAGE_SIZE + PAGE_SIZE);
  const rows = items.map(item => ({ icon: item.icon, title: item.name,
    sub: item.use, value: `${item.price} coins` }));
  return payload(ctx, { title: 'Shop', sub: `Your coins: ${coins}`,
    rows, footer: 'Press purchase, then write your value.', reuse,
    buttons: [
      items.map(item => actionButton(`shop:buy:${item.id}`, `Purchase ${item.name}`, 'Primary')),
      arrows('shop', p, pageCount(SHOP.length)),
    ] });
}

export async function guildPayload(ctx, db, guild, page = 0, { reuseHeader: reuse = null } = {}) {
  const members = guild?.members || [];
  const p = clampPage(page, members.length);
  const slice = members.slice(p * PAGE_SIZE, p * PAGE_SIZE + PAGE_SIZE);
  const rows = await Promise.all(slice.map(async (id) => {
    const u = ctx.client.users.cache.get(id)
      || await ctx.client.users.fetch(id).catch(() => null);
    const xp = db.users[id]?.xp || 0, level = levelFromXp(xp);
    return { icon: id === guild.leader ? '♛' : '★',
      title: u ? u.username : 'member',
      sub: `${id === guild.leader ? 'Leader · ' : ''}Level ${level} · Rank ${rankForLevel(level)}`,
      value: `${xp.toLocaleString('en-US')} XP` };
  }));
  return payload(ctx, { title: guild?.name || 'Guild',
    sub: `${members.length} member${members.length === 1 ? '' : 's'} · Guild XP ${guildXp(db, guild)}`,
    rows, footer: 'Level up together.', reuse,
    buttons: [arrows('guild', p, pageCount(members.length))] });
}
