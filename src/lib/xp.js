import { isProgressPhoto } from './streak.js';
// No levels (da, 2026-12-31): rank comes directly from total XP
// (thresholds in lib/rank.js). XP itself is the only progression.
export const MAX_XP = 14_248_500; // admin-set cap, unchanged
export const xpGain=(rand=Math.random,min=15,max=25)=>{const lo=Math.max(0,Math.min(min,max));const hi=Math.max(lo,max);return lo+Math.floor(rand()*(hi-lo+1));};
export const canGainXp=(last,now,cd=60_000)=>!last||now-last>=cd;
// XP rule: chat gives NO XP. Only a photo attachment in
// #progress earns XP: 15-25, once per member's day, paid on
// the first counted progress photo of the day. Later photos
// that day still count for the streak, they just pay no XP.
export const progressXpCapped = (rec, dateStr) =>
  rec.progressXpDay?.date === dateStr && rec.progressXpDay.paid;
export function applyProgressXp(rec, dateStr, gain) {
  const xpBefore = rec.xp || 0;
  if (progressXpCapped(rec, dateStr))
    return { ok: false, reason: 'paid-today', xp: 0, xpBefore };
  rec.progressXpDay = { date: dateStr, paid: true };
  rec.xp = (rec.xp || 0) + gain;
  return { ok: true, xp: gain, xpBefore };
}
export const isProgressXpPost = ({ inProgress = false, attachments = [] } = {}) =>
  !!inProgress && [...attachments].some(isProgressPhoto);
