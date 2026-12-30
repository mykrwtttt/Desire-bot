import test from 'node:test';
import assert from 'node:assert/strict';
import { nicknameWithRank, applyPenalty, ensureQuests, completeQuest,
  validatePerkValue, questFor, GOALS } from '../src/lib/game.js';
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
    quests: [{ date: '2026-12-24', items: [{ text: 'x', proof: 'guild', done: true }] }] } };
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

test('bio/title over limit rejected, not silently cut', () => {
  assert.equal(validatePerkValue('bio', 'x'.repeat(51)).reason, 'too-long');
  assert.equal(validatePerkValue('bio', 'x'.repeat(50)).ok, true);
  assert.equal(validatePerkValue('title', 'x'.repeat(41)).reason, 'too-long');
});

test('expiring Discord photo link rejected', () => {
  assert.equal(validatePerkValue('photo',
    'https://cdn.discordapp.com/attachments/1/2/a.png?ex=1').reason,
    'photo-link-expires');
  assert.equal(validatePerkValue('photo',
    'https://example.com/a.png').ok, true);
});

test('gif and tiny images are not proof photos', () => {
  assert.equal(isProgressPhoto({ name: 'a.gif', contentType: 'image/gif' }), false);
  assert.equal(isProgressPhoto({ name: 'a.png', contentType: 'image/png',
    width: 50, height: 50, size: 50000 }), false);
  assert.equal(isProgressPhoto({ name: 'a.jpg', contentType: 'image/jpeg',
    width: 1080, height: 1080, size: 200000 }), true);
});
