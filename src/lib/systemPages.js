// Leaderboard panel payloads: XP leaderboard and streak
// leaderboard, each one embed image with the top 5 rows on
// da's panel. No pagination buttons (da, 2027-01-01: removing
// the three buttons is easier than a second page); the
// viewer's own position rides in the embed footer.
import { leaderboardCardPng, streakLeaderboardCardPng } from './playerCard.js';
import { rankForXp, rankLabel } from './game.js';
import { effectiveStreak, effectiveBest } from './streak.js';
import { istDateString } from './social.js';
import { withRenderSlot } from './renderQueue.js';

export const LB_PAGE_SIZE = 5; // leaderboard panel rows 1-5

async function usernames(ctx, slice) {
  return Promise.all(slice.map(async (x) => {
    const u = ctx.client.users.cache.get(x.uid)
      || await ctx.client.users.fetch(x.uid).catch(() => null);
    return u ? u.username : 'member';
  }));
}

// XP leaderboard on da's Jinwoo panel (2026-12-31): top 5,
// position in the footer, no buttons.
export async function leaderboardPayload(ctx, db, userId) {
  const sorted = Object.entries(db.users || {})
    .map(([uid, r]) => ({ uid, xp: Math.max(0, r?.xp || 0) }))
    .filter(x => x.xp > 0)
    .sort((a, b) => b.xp - a.xp || (a.uid < b.uid ? -1 : 1));
  const slice = sorted.slice(0, LB_PAGE_SIZE);
  const ownerId = ctx.config?.ownerId ||
    ctx.client?.guilds?.cache?.get?.(ctx.config?.guildId)?.ownerId;
  const names = await usernames(ctx, slice);
  const rows = slice.map((x, i) => {
    const rank = rankForXp(x.xp);
    return { name: x.uid === ownerId
        ? `${names[i]} [${rankLabel(rank)} Rank]` : names[i],
      rank, xp: x.xp };
  });
  const pos = sorted.findIndex(x => x.uid === userId) + 1;
  return {
    allowedMentions: { parse: [] },
    attachments: [],
    embeds: [ctx.embed('', '', { author: false,
      image: 'attachment://leaderboard.png',
      footer: pos ? `Your position: #${pos} of ${sorted.length}`
        : 'Post a progress photo or do quests to earn XP.' })],
    files: [{ attachment: await withRenderSlot(async () =>
        leaderboardCardPng({ rows })), name: 'leaderboard.png' }],
    components: [],
  };
}

// Streak leaderboard on da's Saitama panel (2027-01-01):
// top 5 current streaks, same shape as the XP leaderboard.
// Ties break on best streak, then uid for a stable order.
export async function streakLeaderboardPayload(ctx, db, userId) {
  const today = istDateString();
  const sorted = Object.entries(db.users || {})
    .map(([uid, r]) => ({ uid, s: r?.progressStreak || {} }))
    .map(x => ({ ...x, days: effectiveStreak(x.s, today),
      best: effectiveBest(x.s, today) }))
    .filter(x => x.days > 0)
    .sort((a, b) => b.days - a.days || b.best - a.best ||
      (a.uid < b.uid ? -1 : 1));
  const slice = sorted.slice(0, LB_PAGE_SIZE);
  const names = await usernames(ctx, slice);
  const rows = slice.map((x, i) => ({ name: names[i], days: x.days }));
  const pos = sorted.findIndex(x => x.uid === userId) + 1;
  return {
    allowedMentions: { parse: [] },
    attachments: [],
    embeds: [ctx.embed('', '', { author: false,
      image: 'attachment://streak-leaderboard.png',
      footer: pos ? `Your position: #${pos} of ${sorted.length}`
        : 'Post a progress photo to start Day 1.' })],
    files: [{ attachment: await withRenderSlot(async () =>
        streakLeaderboardCardPng({ rows })),
      name: 'streak-leaderboard.png' }],
    components: [],
  };
}
