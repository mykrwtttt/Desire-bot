import { isProgressPhoto } from './streak.js';
// No levels (da, 2026-12-31): rank comes directly from total XP
// (thresholds in lib/game.js). XP itself is the only progression.
export const MAX_XP = 14_248_500; // admin-set cap, unchanged
export const xpGain=(rand=Math.random,min=15,max=25)=>{const lo=Math.max(0,Math.min(min,max));const hi=Math.max(lo,max);return lo+Math.floor(rand()*(hi-lo+1));};
export const canGainXp=(last,now,cd=60_000)=>!last||now-last>=cd;
// XP rule (da, 2026-12-29): chat gives NO XP. Only a
// photo attachment in #progress earns message XP (15-25, 60s cooldown,
// 40 gains/IST day). Quest rewards still give XP, and streaks
// are unchanged. Photo definition matches streak/quest proof exactly.
// Progress XP pays only ONCE per IST day, at the hidden payout
// point below; after that, progress photos give no XP until the
// next IST day (streak still counts, quests still pay XP).
export const XP_DAILY_GAIN_CAP = 40;
// Hidden payout point (da, 2026-12-30): streak counts on the first
// progress photo, but progress XP does NOT pay on it. Each day a
// random task number from 2..taskCount is picked secretly; XP pays
// once, only when that many valid progress photos are in. One fake
// photo therefore earns nothing.
export const progressXpCapped = (rec, dateStr) =>
  rec.progressXpDay?.date === dateStr && rec.progressXpDay.paid;
export function applyProgressXp(rec, dateStr, gain,
  { taskCount = 4, rand = Math.random } = {}) {
  const xpBefore = rec.xp || 0;
  if (progressXpCapped(rec, dateStr))
    return { ok: false, reason: 'paid-today', xp: 0, xpBefore };
  if (rec.progressXpDay?.date !== dateStr) {
    const max = Math.max(2, Math.floor(taskCount) || 4);
    rec.progressXpDay = { date: dateStr, count: 0,
      target: 2 + Math.floor(rand() * (max - 1)), paid: false };
  }
  const day = rec.progressXpDay;
  day.count++;
  if (day.count < day.target)
    return { ok: true, waiting: true, xp: 0, xpBefore };
  day.paid = true;
  rec.xp = (rec.xp || 0) + gain;
  return { ok: true, xp: gain, xpBefore };
}
export const isProgressXpPost = ({ inProgress = false, attachments = [] } = {}) =>
  !!inProgress && [...attachments].some(isProgressPhoto);
