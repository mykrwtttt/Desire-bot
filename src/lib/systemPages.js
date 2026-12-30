// Paged panel payloads: leaderboard (5 rows), shop (3 items),
// guild info — all on da's specialized panels, arrows below.
import { shopFrameCardPng, leaderboardCardPng,
  guildInfoCardPng } from './playerCard.js';
import { actionButton, PANEL_COLORS } from './ui.js';
import { SHOP, guildXp, rankForLevel, rankLabel, prestigeSuffix } from './game.js';
import { withRenderSlot } from './renderQueue.js';
import { levelFromXp } from './xp.js';

export const PAGE_SIZE = 3; // shop rows on da's panel
export const LB_PAGE_SIZE = 5; // leaderboard panel rows 1-5
export const pageCount = (n, size = PAGE_SIZE) =>
  Math.max(1, Math.ceil(n / size));
export const clampPage = (page, n, size = PAGE_SIZE) =>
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
    const prestige = Number(db.users[x.uid]?.game?.card?.prestige) || 0;
    const name = u ? u.username : 'member';
    return { name: x.uid === ownerId
        ? `${name} [${rankLabel(rank, prestige)} Rank]` : name,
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

// Shop (da flow, 2026-12-30): one purple-frame card like the
// quest cards, purchase/edit buttons owner-locked under it.
// Owned perks show OWNED and their button edits for free.
export async function shopPayload(ctx, coins, page = 0,
  { ownerId = null, owned = [] } = {}) {
  const p = clampPage(page, SHOP.length);
  const items = SHOP.slice(p * PAGE_SIZE, p * PAGE_SIZE + PAGE_SIZE);
  const suffix = ownerId ? `:${ownerId}` : '';
  // Photo card only (da audit): coins/prices/owned are on the
  // card, purchase buttons below it — no embed repeating them.
  return {
    allowedMentions: { parse: [] },
    attachments: [],
    // Panel has no coins space: balance rides in the footer.
    embeds: [ctx.embed('', '', { author: false,
      image: 'attachment://shop.png', color: PANEL_COLORS.shop,
      footer: `Your coins: ${Number(coins || 0).toLocaleString('en-US')}` })],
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

// Guild info on da's panel (2026-12-30): Guild / Leader /
// Members / Level lines. No guild level field exists, so level
// is derived from guild XP with the player XP curve. Member
// list/pagination have no panel space (waitlist count in footer).
export async function guildPayload(ctx, db, guild) {
  const members = guild?.members || [];
  const leaderUser = guild?.leader
    ? ctx.client.users.cache.get(guild.leader)
      || await ctx.client.users.fetch(guild.leader).catch(() => null)
    : null;
  const xp = guildXp(db, guild);
  return {
    allowedMentions: { parse: [] },
    attachments: [],
    embeds: [ctx.embed('', '', { author: false,
      image: 'attachment://guild-info.png', color: PANEL_COLORS.guildInfo,
      ...(guild?.waitlist?.length
        ? { footer: `${guild.waitlist.length} waiting to join` } : {}) })],
    files: [{ attachment: await withRenderSlot(async () =>
        guildInfoCardPng({ name: guild?.name || 'Guild',
          leader: leaderUser?.username || 'member',
          members: members.length, level: levelFromXp(xp), xp })),
      name: 'guild-info.png' }],
    components: [],
  };
}
