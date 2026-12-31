import test from 'node:test';
import assert from 'node:assert/strict';
import { nicknameWithRank, rankLabel, applyPenalty, ensureQuests,
  completeQuest, activeGoals, cleanGoals, questFor, GOALS }
  from '../src/lib/game.js';
import { isProgressPhoto } from '../src/lib/streak.js';

test('nickname keeps full rank suffix within 32 chars', () => {
  const n = nicknameWithRank('a'.repeat(40), 'SS');
  assert.equal(n.length, 32);
  assert.ok(n.endsWith('[SS Rank]'));
});

test('many goals make more tasks, capped at 8', () => {
  const rec = { xp: 0, game: { goals: [...GOALS], recentTasks: [] } };
  assert.equal(questFor('1', '2026-12-30', rec).items.length, 8);
});

test('offline penalty is daily and floors at 0, never negative', () => {
  const rec = { xp: 30, game: { goals: ['study'],
    quests: [{ date: '2026-12-24', items: [{ text: 'x', proof: 'progress-photo', done: true }] }] } };
  ensureQuests(rec, '1', '2026-12-25');
  const r = applyPenalty(rec, '2026-12-30'); // 5 missed days
  assert.equal(r.missedDays, 5);
  assert.equal(rec.xp, 0);
  // Running again the same day does not charge twice.
  assert.equal(applyPenalty(rec, '2026-12-30').ok, false);
  assert.equal(rec.xp, 0);
});

test('a day with one item done is not penalised', () => {
  const rec = { xp: 100, game: { goals: ['study'] } };
  ensureQuests(rec, '1', '2026-12-29');
  completeQuest(rec, '2026-12-29', 'progress-photo', 'photo:aaa');
  assert.equal(applyPenalty(rec, '2026-12-30').ok, false);
  assert.equal(rec.xp, 108); // 100 + first task share
});

test('same proof photo cannot complete two tasks', () => {
  const rec = { xp: 0, game: { goals: ['study'] } };
  ensureQuests(rec, '1', '2026-12-30');
  assert.equal(completeQuest(rec, '2026-12-30', 'progress-photo', 'photo:same').ok, true);
  const again = completeQuest(rec, '2026-12-30', 'progress-photo', 'photo:same');
  assert.equal(again.ok, false);
  assert.equal(again.reason, 'duplicate-proof');
});

test('rank label is plain, no prestige star (prestige removed)', () => {
  assert.equal(rankLabel('SS'), 'SS');
  assert.equal(rankLabel('A'), 'A');
  assert.equal(rankLabel(''), 'E');
  assert.equal(rankLabel(undefined), 'E');
  const nick = nicknameWithRank('a'.repeat(40), 'SS');
  assert.ok(nick.length <= 32);
  assert.ok(nick.endsWith('[SS Rank]'));
  assert.doesNotMatch(nick, /★/);
});

test('locked goals win over legacy mirrors, junk goals dropped', () => {
  assert.deepEqual(cleanGoals(['coding', 'nope', 'study', 'coding']),
    ['study', 'coding']);
  // Legacy 16-goal names migrate onto the 8, deduped.
  assert.deepEqual(cleanGoals(['body', 'fitness', 'exam', 'chess',
    'discipline', 'mindfulness', 'money', 'music', 'writing']),
    ['study', 'workout', 'business', 'reading', 'habits', 'art']);
  assert.deepEqual(cleanGoals('study'), []);
  // Locked set (onboarding / staff quest-change) is authoritative.
  assert.deepEqual(activeGoals({ game: {
    lockedGoals: ['coding'], goals: ['study'], goal: 'study' } }),
    ['coding']);
  // Pre-lock records keep working from the mirror fields.
  assert.deepEqual(activeGoals({ game: { goals: ['study'] } }), ['study']);
  assert.deepEqual(activeGoals({ game: { goal: 'chess' } }), ['study']);
  assert.deepEqual(activeGoals({ game: {} }), []);
});

test('gif and tiny images are not proof photos', () => {
  assert.equal(isProgressPhoto({ name: 'a.gif', contentType: 'image/gif' }), false);
  assert.equal(isProgressPhoto({ name: 'a.png', contentType: 'image/png',
    width: 50, height: 50, size: 50000 }), false);
  assert.equal(isProgressPhoto({ name: 'a.jpg', contentType: 'image/jpeg',
    width: 1080, height: 1080, size: 200000 }), true);
});
