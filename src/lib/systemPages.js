// Paged panel payload: leaderboard (5 rows) on da's panel,
// arrows below. Shop/guild pages removed 2026-12-31 (da).
import { leaderboardCardPng } from './playerCard.js';
import { actionButton, PANEL_COLORS } from './ui.js';
import { rankForLevel, rankLabel } from './game.js';
import { withRenderSlot } from './renderQueue.js';
import { levelFromXp } from './xp.js';

export const LB_PAGE_SIZE = 5; // leaderboard panel rows 1-5
export const pageCount = (n, size = LB_PAGE_SIZE) =>
  Math.max(1, Math.ceil(n / size));
export const clampPage = (page, n, size = LB_PAGE_SIZE) =>
  Math.max(0, Math.min(pageCount(n, size) - 1, Number(page) || 0));

const arrows = (kind, page, pages) => [
  actionButton(`${kind}:page:${page - 1}`, '◀', 'Secondary', page <= 0),
  actionButton(`${kind}:page:${page}`, `Page ${page + 1} of ${pages}`, 'Secondary', true),
  actionButton(`${kind}:page:${page + 1}`, '▶', 'Secondary', page >= pages - 1),
];

// Leaderboard on da's panel (2026-12-30): one embed image,
// rows 1-5 of the current page, arrows/jump buttons below.
// Position rides in the embed footer (not on the panel).
export async function leaderboardPayload(ctx, db, userId, page = 0) {
  const sorted = Object.entries(db.users || {})
    .map(([uid, r]) => ({ uid, xp: Math.max(0, r?.xp || 0) }))
    .filter(x => x.xp > 0)
    .sort((a, b) => b.xp - a.xp || (a.uid < b.uid ? -1 : 1));
  const p = clampPage(page, sorted.length, LB_PAGE_SIZE);
  const slice = sorted.slice(p * LB_PAGE_SIZE, p * LB_PAGE_SIZE + LB_PAGE_SIZE);
  const ownerId = ctx.config?.ownerId ||
    ctx.client?.guilds?.cache?.get?.(ctx.config?.guildId)?.ownerId;
  const rows = await Promise.all(slice.map(async (x) => {
    const u = ctx.client.users.cache.get(x.uid)
      || await ctx.client.users.fetch(x.uid).catch(() => null);
    const level = levelFromXp(x.xp);
    const rank = rankForLevel(level);
    const name = u ? u.username : 'member';
    return { name: x.uid === ownerId
        ? `${name} [${rankLabel(rank)} Rank]` : name,
      level, xp: x.xp };
  }));
  const pos = sorted.findIndex(x => x.uid === userId) + 1;
  const pages = pageCount(sorted.length, LB_PAGE_SIZE);
  const jump = [];
  if (pages > 3) {
    jump.push(actionButton('lb:page:0', 'First', 'Secondary', p === 0));
    if (pos) jump.push(actionButton(
      `lb:page:${Math.floor((pos - 1) / LB_PAGE_SIZE)}`,
      'My position', 'Primary'));
    jump.push(actionButton(`lb:page:${pages - 1}`, 'Last',
      'Secondary', p === pages - 1));
  }
  return {
    allowedMentions: { parse: [] },
    attachments: [],
    embeds: [ctx.embed('', '', { author: false,
      image: 'attachment://leaderboard.png', color: PANEL_COLORS.leaderboard,
      footer: pos ? `Your position: #${pos} of ${sorted.length}`
        : 'Post a progress photo or do quests to earn XP.' })],
    files: [{ attachment: await withRenderSlot(async () =>
        leaderboardCardPng({ rows })), name: 'leaderboard.png' }],
    components: ctx.buttons(...(jump.length
      ? [arrows('lb', p, pages), jump] : [arrows('lb', p, pages)])),
  };
}
