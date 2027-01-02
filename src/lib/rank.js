// Ranks — pure logic (no discord.js, tests stay light).
// XP is the only currency; rank comes directly from total XP.

// Many ranks, slow climb, NO levels (da, 2026-12-31): rank is
// decided directly by total XP. Thresholds are the old rank
// unlock points converted to XP, so nobody gains/loses rank.
// Role name = `rank ${name}` (existing role only; bot never creates it).
export const RANKS = [
  [0, 'E'], [1150, 'D'], [7030, 'C'], [33925, 'B'],
  [126825, 'A'], [386080, 'S'], [1192550, 'SS'],
];
export const rankForXp = (xp) =>
  [...RANKS].reverse().find(([at]) => (xp || 0) >= at)?.[1] || 'E';
// Progress toward the next rank, for the hunter card XP bar.
export function rankProgress(xp) {
  const total = Math.max(0, Math.floor(xp || 0));
  const i = RANKS.findIndex(([, r]) => r === rankForXp(total));
  const [currentAt, rank] = RANKS[i];
  const next = RANKS[i + 1] || null;
  return { rank, xp: total, currentAt,
    nextRank: next?.[1] || null, nextAt: next?.[0] ?? total,
    neededForNext: next ? next[0] - total : 0,
    pct: next ? Math.max(0, Math.min(100,
      Math.round((total - currentAt) / (next[0] - currentAt) * 100))) : 100 };
}
export const rankLabel = (rank) => rank || 'E';
// Nickname shows rank in brackets: name [E Rank] — bot sets it,
// members cannot. The server owner's nickname cannot be edited
// by any bot (audit 54), so their rank shows on their card,
// leaderboard row and profile instead.
export const nicknameWithRank = (name, rank) => {
  const base = String(name || 'member')
    .replace(/^\[[^\]]+ Rank\]\s*/, '').replace(/\s*\[[^\]]+ Rank\]$/, '').trim() || 'member';
  const suffix = ` [${rankLabel(rank)} Rank]`;
  // Discord nicknames cap at 32 chars: trim the NAME, never the
  // rank suffix (a sliced "[SS Ra" reads broken and loses rank).
  return base.slice(0, Math.max(1, 32 - suffix.length)).trimEnd() + suffix;
};
export const rankRoleName = (rank) => `rank ${rank}`;
export const nextRank = (xp) => RANKS.find(([at]) => at > (xp || 0)) || null;
