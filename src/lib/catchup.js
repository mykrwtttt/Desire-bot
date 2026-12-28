// Offline catch-up (pure, testable): when the bot comes back online it
// reconciles work missed while offline from server history. Every merge
// here is idempotent — running it twice changes nothing the second time.
import { HELPER_TARGET } from './forum.js';
import { istParts } from './daily.js';
import { STREAK_EPOCH, migrateStreakEpoch } from './streak.js';

const dayNum = (d) => Math.round(Date.parse(d) / 86_400_000);

// Streak rebuilt from activity dates ('YYYY-MM-DD' IST strings).
export function streakFromDates(dates, today) {
  // Epoch floor: pre-launch dates never count; future dates are invalid.
  const uniq = [...new Set((dates || []).filter(d => d && d >= STREAK_EPOCH && d <= today))].sort();
  if (!uniq.length) return { count: 0, lastDate: null, best: 0 };
  let best = 1, run = 1;
  for (let i = 1; i < uniq.length; i++) {
    run = dayNum(uniq[i]) - dayNum(uniq[i - 1]) === 1 ? run + 1 : 1;
    best = Math.max(best, run);
  }
  const lastDate = uniq[uniq.length - 1];
  // Current run only counts if it ends today or yesterday.
  const fresh = dayNum(today) - dayNum(lastDate) <= 1;
  return { count: fresh ? run : 0, lastDate, best };
}

// Merge a history scan into the stored streak. Never downgrades a
// newer/longer stored streak; best is always the max seen.
export function mergeStreak(rec, dates, today) {
  migrateStreakEpoch(rec, today); // repair pre-epoch/inflated stored data first
  const scanned = streakFromDates(dates, today);
  const prev = rec.progressStreak || { count: 0, lastDate: null, best: 0 };
  if (!scanned.lastDate) return { changed: false, streak: prev };
  const newer = !prev.lastDate || scanned.lastDate > prev.lastDate;
  const sameDayLonger = scanned.lastDate === prev.lastDate && scanned.count > (prev.count || 0);
  if (!newer && !sameDayLonger) {
    if (scanned.best > (prev.best || 0)) {
      rec.progressStreak = { ...prev, best: scanned.best };
      return { changed: true, streak: rec.progressStreak };
    }
    return { changed: false, streak: prev };
  }
  rec.progressStreak = { count: scanned.count, lastDate: scanned.lastDate,
    best: Math.max(prev.best || 0, scanned.best, scanned.count) };
  return { changed: true, streak: rec.progressStreak };
}

// Helper counts from a forum history scan: take the max per forum so
// live-counted contributions are never double-counted on re-scan.
export function mergeHelperCounts(rec, scanned) {
  rec.forumHelp ??= {};
  let changed = false;
  const earned = [];
  for (const [forum, n] of Object.entries(scanned || {})) {
    if (n > (rec.forumHelp[forum] || 0)) { rec.forumHelp[forum] = n; changed = true; }
    if ((rec.forumHelp[forum] || 0) >= HELPER_TARGET) earned.push(forum);
  }
  return { changed, earned };
}

// Bump messages not yet counted (by message id). Re-running with the
// updated seen-list returns nothing — no double supporter bumps.
export function unseenBumps(messages, seenIds) {
  const seen = new Set(seenIds || []);
  return (messages || []).filter(m => m && m.id && !seen.has(m.id));
}

// Members who joined while the bot was offline: joined after the last
// heartbeat, human, screening passed, not already welcomed.
export function missedJoins(members, lastSeenAt, welcomedIds = []) {
  if (!lastSeenAt) return []; // first boot: never welcome-spam old members
  const welcomed = new Set(welcomedIds);
  return (members || []).filter(m => m && !m.user?.bot && !m.pending &&
    m.joinedTimestamp && m.joinedTimestamp > lastSeenAt && !welcomed.has(m.id));
}

// Daily duplicate guard from history (data lost / fresh host): the bot's
// own 'daily' embed already posted today (IST) means do not post again.
export function dailyAlreadyPosted(messages, botId, today) {
  return (messages || []).some(m => m.author?.id === botId &&
    m.embeds?.[0]?.title === 'daily' &&
    istParts(new Date(m.createdTimestamp)).date === today);
}

// Forum prompt restore from history: latest bot prompt in a thread maps
// back to lifecycle state, so a lost db never re-asks the same question.
const PROMPT_STAGE = {
  'is your issue resolved?': 'resolved',
  'do you still need help?': 'need',
  'are you still looking for a partner?': 'partner',
  // Answered states: restoring these prevents auto-closing answered posts.
  'no problem': 'wait',
  'help needed': 'helpers',
  'partner match': 'partners',
  'post closed': 'close',
};
export function forumPromptState(messages, botId) {
  let latest = null;
  for (const m of messages || []) {
    if (m.author?.id !== botId) continue;
    const stage = PROMPT_STAGE[m.embeds?.[0]?.title];
    if (stage && (!latest || m.createdTimestamp > latest.askedAt))
      latest = { stage, askedAt: m.createdTimestamp };
  }
  return latest;
}
