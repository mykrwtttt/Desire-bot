// Streak rescue week (da, 2027-01-01): a missed day holds the
// streak for 7 days, a photo inside the week continues it,
// best is always kept, and exactly 3 English DMs are due
// (rescue days 1, 4 and 7) — never daily spam.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextProgressStreak, effectiveStreak, effectiveBest,
  streakRescueDm, STREAK_RESCUE_DAYS } from '../src/lib/streak.js';
import { streakFromDates } from '../src/lib/catchup.js';
import { mergeStreakNewDates } from '../src/lib/bootCache.js';

const rec = (count, lastDate, best = count) =>
  ({ progressStreak: { count, lastDate, best } });

test('rescue: photo inside the week continues, after it resets', () => {
  assert.equal(STREAK_RESCUE_DAYS, 7);
  // Last photo 20 Jan (Day 4): next day, mid-week and the final
  // rescue day all continue to Day 5.
  for (const day of ['2027-01-21', '2027-01-24', '2027-01-27']) {
    const r = nextProgressStreak(rec(4, '2027-01-20', 9), day);
    assert.equal(r.count, 5, day);
    assert.equal(r.reset, false, day);
    assert.equal(r.best, 9, day);
  }
  // Day 8 after the last photo: gone, restart at Day 1, best kept.
  const gone = nextProgressStreak(rec(4, '2027-01-20', 9), '2027-01-28');
  assert.equal(gone.count, 1);
  assert.equal(gone.reset, true);
  assert.equal(gone.best, 9);
});

test('rescue: streak stays visible all week, then reads 0', () => {
  const s = { count: 4, lastDate: '2027-01-20', best: 9 };
  assert.equal(effectiveStreak(s, '2027-01-20'), 4);
  assert.equal(effectiveStreak(s, '2027-01-23'), 4);
  assert.equal(effectiveStreak(s, '2027-01-27'), 4);
  assert.equal(effectiveStreak(s, '2027-01-28'), 0);
  assert.equal(effectiveBest(s, '2027-01-28'), 9);
});

test('rescue: catch-up rebuilds use the same week rule', () => {
  const dates = ['2026-12-30', '2027-01-05', '2027-01-12'];
  const r = streakFromDates(dates, '2027-01-12');
  assert.equal(r.count, 3); // 6- and 7-day gaps still continue
  const stale = streakFromDates(dates, '2027-01-20');
  assert.equal(stale.count, 0); // 8 days after the last photo
  assert.equal(stale.best, 3);
  const m = rec(2, '2027-01-20', 2);
  mergeStreakNewDates(m, ['2027-01-27'], '2027-01-27');
  assert.equal(m.progressStreak.count, 3);
  const m2 = rec(2, '2027-01-20', 2);
  mergeStreakNewDates(m2, ['2027-01-28'], '2027-01-28');
  assert.equal(m2.progressStreak.count, 1);
  assert.equal(m2.progressStreak.best, 2);
});

test('rescue DMs: only days 1, 4 and 7, all English', () => {
  const r = rec(4, '2027-01-20', 9);
  const due = ['2027-01-21', '2027-01-22', '2027-01-23', '2027-01-24',
    '2027-01-25', '2027-01-26', '2027-01-27', '2027-01-28']
    .map((d) => streakRescueDm(r, d, '<#123>')?.stage || null);
  assert.deepEqual(due, [1, null, null, 2, null, null, 3, null]);
  const first = streakRescueDm(r, '2027-01-21', '<#123>');
  assert.match(first.title, /Day 4 is still alive/);
  assert.match(first.desc, /4-day streak/);
  assert.match(first.desc, /Day 5/);
  assert.match(first.desc, /27 Jan/);
  assert.match(first.desc, /<#123>/);
  const last = streakRescueDm(r, '2027-01-27', '<#123>');
  assert.match(last.desc, /gone forever/);
  assert.match(last.desc, /best streak of \*\*9 days\*\* stays saved/);
  // No streak, no DM.
  assert.equal(streakRescueDm({}, '2027-01-21', '<#123>'), null);
  assert.equal(streakRescueDm(rec(0, '2027-01-20'), '2027-01-21', '<#123>'), null);
});

import { isDesireBotCmdline } from '../src/lib/instanceLock.js';
test('instance lock: reused pid of another process is not the bot', () => {
  assert.equal(isDesireBotCmdline(
    'node /home/container/desire-bot/src/index.js'), true);
  assert.equal(isDesireBotCmdline('/bin/bash -c npm install'), false);
  assert.equal(isDesireBotCmdline(''), false);
  assert.equal(isDesireBotCmdline(null), false);
});

import { tzDateString, tzHour, graceDateFor, userTimezone,
  isKnownTimezone } from '../src/lib/social.js';
test('per-user timezone: date, hour and grace follow the member', () => {
  const t = new Date('2027-01-01T20:30:00Z'); // 2 AM IST, 3:30 PM NY
  assert.equal(tzDateString(t, 'Asia/Kolkata'), '2027-01-02');
  assert.equal(tzDateString(t, 'America/New_York'), '2027-01-01');
  assert.equal(tzHour(t, 'Asia/Kolkata'), 2);
  assert.equal(graceDateFor(new Date('2027-01-01T19:30:00Z'),
    'Asia/Kolkata'), '2027-01-01');
  assert.equal(userTimezone({}), 'Asia/Kolkata');
  assert.equal(userTimezone({ timezone: 'America/New_York' }),
    'America/New_York');
  assert.equal(userTimezone({ timezone: 'Mars/Olympus' }),
    'Asia/Kolkata');
  assert.equal(isKnownTimezone('Europe/London'), true);
});

import { timezoneFromRoleNames, syncTimezone } from '../src/lib/social.js';
test('timezone comes from onboarding country/continent role', () => {
  assert.equal(timezoneFromRoleNames(['﹒india', 'study']), 'Asia/Kolkata');
  assert.equal(timezoneFromRoleNames(['Europe', 'workout']), 'Europe/Berlin');
  assert.equal(timezoneFromRoleNames(['North America']), 'America/New_York');
  assert.equal(timezoneFromRoleNames(['study']), null);
  const rec = {};
  const member = { roles: { cache: new Map([['1', { name: 'Japan' }]]) } };
  assert.equal(syncTimezone(rec, member), true);
  assert.equal(rec.timezone, 'Asia/Tokyo');
});
