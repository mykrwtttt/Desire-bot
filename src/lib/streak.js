// Progress streak: consecutive IST days posting in #progress. Unlimited —
// Day 1, 2, 3, 4, 5... unlimited. Missed day = reset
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
// Streak confirmation is shown only in #progress. The first progress post
// of the day confirms the streak (even if today's streak was already earned
// in #help/#partner/#resources, where no streak message is ever sent). One
// repeat progress post the same day gets the already-counted note; further
// posts stay silent so the channel does not fill with bot replies.
export function streakNoticeKind(rec = {}, today, inProgress) {
  if (!inProgress) return null;
  const notice = rec.streakNotice?.date === today ? rec.streakNotice : null;
  if (!notice?.started) return 'started';
  if (!notice?.already) return 'already';
  return null;
}
export function markStreakNotice(rec, today, kind) {
  const notice = rec.streakNotice?.date === today
    ? rec.streakNotice : { date: today, started: false, already: false };
  notice[kind] = true;
  rec.streakNotice = notice;
  return notice;
}
export function streakNoticeText(kind, r, author) {
  if (kind === 'already')
    return `Already counted for today ${author} ✅\n\nYour streak is on **Day ${r.count}**. Post tomorrow and it becomes **Day ${r.count + 1}**.\n\n» Best streak: **${r.best} days**`;
  if (r.reset)
    return `Your streak has started again ${author}\n\nStarting again from **Day 1** — post tomorrow to reach Day 2.\n\n» Best streak: **${r.best} days**`;
  if (r.count === 1)
    return `Your streak has started ${author} — **Day 1** 🔥\n\nPost your progress again tomorrow — that makes **Day 2**.\n\n» Best streak: **${r.best} days**`;
  return `Your streak has started for today ${author} — **Day ${r.count}** ${streakFlame(r.count)}\n\nCome back tomorrow — Day ${r.count + 1} is waiting for you.\n\n» Best streak: **${r.best} days**`;
}
export function effectiveStreak(s = {}, today) {
  if (!s.lastDate || !Number.isFinite(s.count)) return 0;
  const diff = Math.round((Date.parse(today) - Date.parse(s.lastDate)) / 86_400_000);
  return diff === 0 || diff === 1 ? s.count : 0;
}
