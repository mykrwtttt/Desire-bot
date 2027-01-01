// Progress streak: days in the member's own timezone
// posting a PHOTO in #progress.
// Text-only messages never count. Unlimited —
// Day 1, 2, 3, 4, 5... unlimited. A missed day does NOT
// break it (da, 2027-01-01): the streak is held in a 7-day
// rescue window and a photo inside that week continues it
// (Day N -> Day N+1). Only after the full week with no
// photo does it reset to Day 1. Best streak is always kept.
//
// STREAK_EPOCH: the feature launched 2026-12-28 (Asia/Kolkata). Activity
// before that date must NEVER count — history rebuilds and stored records
// from before launch inflated launch-day streaks to Day 2. Every streak
// path (live, catch-up, leaderboard, stored data) clamps to the epoch.
export const STREAK_EPOCH = '2026-12-28';
// Rescue window: a photo up to 7 days after the last counted
// day still continues the streak. DM nudges land on rescue
// days 1, 4 (three days later) and 7 (the final day) at
// 8 PM in the member's timezone — three messages in the
// week, never daily spam.
export const STREAK_RESCUE_DAYS = 7;
export const STREAK_RESCUE_DM_DAYS = [1, 4, 7];
export const STREAK_RESCUE_DM_HOUR_IST = 20;
const dayMs = 86_400_000;
export const daysBetween = (a, b) =>
  Math.round((Date.parse(b) - Date.parse(a)) / dayMs);
// Max streak physically possible with lastDate = d (epoch day itself = 1).
export const maxStreakOn = (d) => (d && d >= STREAK_EPOCH ? daysBetween(STREAK_EPOCH, d) + 1 : 0);
const sane = (n) => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);

// Repair a stored record against the epoch. Idempotent. Returns true if
// anything changed. Pre-epoch records are wiped (count/best/hash/notice);
// inflated counts/best are clamped to what is possible since launch.
export function migrateStreakEpoch(rec, today) {
  const prev = rec.progressStreak;
  if (!prev) return false;
  let changed = false;
  if (!prev.lastDate || prev.lastDate < STREAK_EPOCH || prev.lastDate > today) {
    if (prev.count || prev.best || prev.lastDate) changed = true;
    rec.progressStreak = { count: 0, lastDate: null, best: 0 };
    if (rec.lastStreakHash) { delete rec.lastStreakHash; changed = true; }
    if (rec.streakNotice) { delete rec.streakNotice; changed = true; }
    return changed;
  }
  const count = Math.min(sane(prev.count), maxStreakOn(prev.lastDate));
  const best = Math.max(count, Math.min(sane(prev.best), maxStreakOn(today)));
  if (count !== prev.count || best !== prev.best) {
    rec.progressStreak = { count, lastDate: prev.lastDate, best };
    // Re-announce the corrected day on the next #progress post.
    if (rec.streakNotice?.date === today) delete rec.streakNotice;
    changed = true;
  }
  return changed;
}

export function nextProgressStreak(rec = {}, today) {
  // Before launch nothing counts.
  if (!today || today < STREAK_EPOCH)
    return { count: 0, lastDate: null, best: 0, alreadyToday: false, reset: false };
  let prev = rec.progressStreak || { count: 0, lastDate: null, best: 0 };
  // Pre-epoch (or future-dated) stored record = no record at all.
  if (!prev.lastDate || prev.lastDate < STREAK_EPOCH || prev.lastDate > today)
    prev = { count: 0, lastDate: null, best: 0 };
  const prevCount = Math.min(sane(prev.count), maxStreakOn(prev.lastDate));
  const prevBest = Math.min(sane(prev.best), maxStreakOn(today));
  if (prev.lastDate === today)
    return { count: prevCount, lastDate: today, best: Math.max(prevBest, prevCount),
      alreadyToday: true, reset: false };
  const diff = prev.lastDate ? daysBetween(prev.lastDate, today) : null;
  const rescued = diff !== null && diff >= 1 && diff <= STREAK_RESCUE_DAYS;
  const count = Math.min(rescued ? prevCount + 1 : 1, maxStreakOn(today));
  return { count, lastDate: today, best: Math.max(prevBest, count),
    alreadyToday: false,
    reset: diff !== null && diff > STREAK_RESCUE_DAYS && prevCount > 0 };
}
// Photo-only streak: a real image attachment (png/jpg/jpeg/webp/avif).
// Video, audio, files, stickers, embeds and image links do not count.
const PHOTO_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg',
  'image/webp', 'image/avif', 'image/heic', 'image/heif']);
const PHOTO_EXT = /\.(?:png|jpe?g|webp|avif|heic|heif)$/i;
export function isProgressPhoto(att) {
  if (!att) return false;
  // A GIF meme / 1x1 / tiny sticker-sized image is not proof of
  // work. Real photos and screenshots are far bigger than this.
  if (att.width && att.height && (att.width < 200 || att.height < 200))
    return false;
  if (att.size && att.size < 8 * 1024) return false;
  const type = String(att.contentType || '').toLowerCase().split(';')[0].trim();
  if (PHOTO_TYPES.has(type)) return true;
  // Wrong/generic contentType (octet-stream) with a real photo
  // name still counts; a video type never does.
  if (type.startsWith('video/') || type.startsWith('audio/')) return false;
  return PHOTO_EXT.test(String(att.name || '').split(/[?#]/)[0]) ||
    PHOTO_EXT.test(String(att.url || '').split(/[?#]/)[0]);
}
export function hasProgressPhoto(msgOrAttachments) {
  const atts = msgOrAttachments?.attachments ?? msgOrAttachments;
  if (!atts) return false;
  const list = typeof atts.values === 'function' ? [...atts.values()]
    : Array.isArray(atts) ? atts : [];
  return list.some(isProgressPhoto);
}
export const streakFlame = (n) => n >= 30 ? '🔥🔥🔥' : n >= 7 ? '🔥🔥' : '🔥';
// Streak confirmation is shown only in the progress channel, ONCE
// per day per member (da, 2026-12-31): the first counted photo of
// the day gets the card, later photos that day stay silent. The
// mark lives in the DB record, so a bot restart cannot repost it.
export const STREAK_NOTE_DELETE_MS = 30 * 60_000; // auto-delete after 30 min
export function streakNoticeKind(rec = {}, today, inProgress) {
  if (!inProgress) return null;
  const notice = rec.streakNotice?.date === today ? rec.streakNotice : null;
  return notice?.started ? null : 'started';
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
    return `Already counted for today\n\nYour streak is on **Day ${r.count}**. Post a photo tomorrow and it becomes **Day ${r.count + 1}**.\n\n» Best streak: **${r.best} days**`;
  if (r.reset)
    return `Your streak has started again\n\nStarting again from **Day 1** — post a photo tomorrow to reach Day 2.\n\n» Best streak: **${r.best} days**`;
  if (r.count === 1)
    return `Your streak has started — **Day 1**\n\nPost a progress photo again tomorrow — that makes **Day 2**.\n\n» Best streak: **${r.best} days**`;
  return `Your streak has started for today — **Day ${r.count}** ${streakFlame(r.count)}\n\nCome back tomorrow — Day ${r.count + 1} is waiting for you. The streak day resets at midnight in your timezone.\n\n» Best streak: **${r.best} days**`;
}
export function effectiveStreak(s = {}, today) {
  if (!s.lastDate || s.lastDate < STREAK_EPOCH || s.lastDate > today) return 0;
  const diff = daysBetween(s.lastDate, today);
  // Held through the whole rescue week; gone only after it.
  return diff <= STREAK_RESCUE_DAYS
    ? Math.min(sane(s.count), maxStreakOn(s.lastDate)) : 0;
}
const addDays = (dateStr, n) =>
  new Date(Date.parse(dateStr) + n * dayMs).toISOString().slice(0, 10);
const prettyDate = (dateStr) => new Date(`${dateStr}T00:00:00Z`)
  .toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
// The rescue DM due today for this record, or null. Pure: the
// module owns sending + once-per-stage dedupe. All English
// (da: the audience is English), warm, never spammy.
export function streakRescueDm(rec = {}, today, progressMention) {
  const s = rec.progressStreak;
  if (!s?.lastDate || !sane(s.count)) return null;
  const diff = daysBetween(s.lastDate, today);
  if (!STREAK_RESCUE_DM_DAYS.includes(diff)) return null;
  const n = Math.min(sane(s.count), maxStreakOn(s.lastDate));
  const best = Math.max(n, sane(s.best));
  const deadline = prettyDate(addDays(s.lastDate, STREAK_RESCUE_DAYS));
  const where = progressMention || 'the progress channel';
  if (diff === 1) return { stage: 1, title: `🔥 Day ${n} is still alive`,
    desc: `Hey. No proof from you today — yet.\n\nYour ${n}-day streak is being held for you, not broken. One progress photo in ${where} and it becomes **Day ${n + 1}**.\n\nYou have until **${deadline}**. No rush tonight, just do not disappear.` };
  if (diff === 4) return { stage: 2, title: '⌛ Your streak is getting cold',
    desc: `${n} days of showing up, and now silence?\n\nIt is still yours. One small proof photo in ${where} brings it back to **Day ${n + 1}** — it does not need to be a perfect day, just a real one.\n\nSave it by **${deadline}**.` };
  return { stage: 3, title: '🔥 Last chance. Tonight it ends.',
    desc: `This is it. Your **Day ${n}** streak is gone forever after midnight.\n\nOne photo in ${where} before then and it lives on at **Day ${n + 1}**. That is all it takes.\n\nYour best streak of **${best} days** stays saved either way — but this one does not have to end tonight.` };
}
export function effectiveBest(s = {}, today) {
  if (!s.lastDate || s.lastDate < STREAK_EPOCH) return 0;
  return Math.max(effectiveStreak(s, today),
    Math.min(sane(s.best), maxStreakOn(today)));
}
