// Progress streak: consecutive IST days posting in #progress. Unlimited —
// Day 1, 2, 3, 4, 5... jitne din continue, utna bada. Missed day = reset
// to Day 1 with a kind message, best streak remembered.
export function nextProgressStreak(rec = {}, today) {
  const prev = rec.progressStreak || { count: 0, lastDate: null, best: 0 };
  if (prev.lastDate === today)
    return { ...prev, alreadyToday: true, reset: false };
  const dayMs = 86_400_000;
  const diff = prev.lastDate
    ? Math.round((Date.parse(today) - Date.parse(prev.lastDate)) / dayMs) : null;
  const pc = Number.isFinite(prev.count) ? prev.count : 0;
  const count = diff === 1 ? pc + 1 : 1;
  return { count, lastDate: today, best: Math.max(Number.isFinite(prev.best) ? prev.best : 0, count),
    alreadyToday: false, reset: diff !== null && diff > 1 && prev.count > 0 };
}
export const streakFlame = (n) => n >= 30 ? '🔥🔥🔥' : n >= 7 ? '🔥🔥' : '🔥';
export function effectiveStreak(s = {}, today) {
  if (!s.lastDate || !Number.isFinite(s.count)) return 0;
  const diff = Math.round((Date.parse(today) - Date.parse(s.lastDate)) / 86_400_000);
  return diff === 0 || diff === 1 ? s.count : 0;
}
