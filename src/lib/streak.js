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
  const count = diff === 1 ? prev.count + 1 : 1;
  return { count, lastDate: today, best: Math.max(prev.best || 0, count),
    alreadyToday: false, reset: diff !== null && diff > 1 && prev.count > 0 };
}
export const streakFlame = (n) => n >= 30 ? '🔥🔥🔥' : n >= 7 ? '🔥🔥' : '🔥';
