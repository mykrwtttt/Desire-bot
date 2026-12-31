// Audit bundle 2 (da, 2026-12-30): quest scaling 4-8 tasks,
// load budget, partial reward + revoke, proof quality, automod
// false positives. Updated for the 2026-12-31 simplification:
// XP is the only currency (no coins/shop/prestige), no guilds,
// quest goals are locked from onboarding (staff /quest-change
// only) instead of member goal picking.
import test from 'node:test';
import assert from 'node:assert/strict';
import { questFor, questTaskCount, questReward, ensureQuests,
  completeQuest, revokeQuestItem, lockGoals, activeGoals,
  goalsFromRoleNames,
  helpProofOk, replyProofOk, GOALS, QUEST_LOAD_BUDGET } from '../src/lib/game.js';
import { xpForLevel } from '../src/lib/xp.js';
import { hasLink, checkContent } from '../src/lib/automod.js';
import { questCardPng } from '../src/lib/playerCard.js';

test('more goals = more tasks up to 8, reward grows', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 16].map(questTaskCount),
    [4, 4, 5, 6, 7, 8, 8]);
  assert.deepEqual(questReward(4), { xp: 50 });
  assert.deepEqual(questReward(8), { xp: 90 });
  for (const n of [1, 3, 5, 6, 16]) {
    const q = questFor('u', '2026-12-30',
      { xp: 0, game: { goals: GOALS.slice(0, n) } });
    assert.equal(q.items.length, questTaskCount(n), `${n} goals`);
    assert.equal(q.items.filter(i => i.kind === 'server').length, 1);
    assert.equal(new Set(q.items.map(i => i.text)).size, q.items.length);
    assert.equal(q.coins, undefined, 'XP only, no coin reward');
  }
  // Every picked goal appears within 3 days even at 16 goals.
  const seen = new Set();
  for (let d = 0; d < 3; d++) {
    const date = new Date(Date.UTC(2027, 0, 1 + d))
      .toISOString().slice(0, 10);
    questFor('u', date, { xp: 0, game: { goals: [...GOALS] } })
      .items.forEach(i => seen.add(i.kind));
  }
  for (const g of GOALS.filter(g => g !== 'workout'))
    assert.ok(seen.has(g), `${g} gets its turn`);
});

test('total load capped by rank, SS whole quest about 6 hours', () => {
  for (const [level, rank] of [[0, 'E'], [85, 'SS']]) {
    for (const n of [1, 6, 16]) {
      const q = questFor('u', '2026-12-30',
        { xp: xpForLevel(level), game: { goals: GOALS.slice(0, n) } });
      assert.equal(q.rank, rank);
      assert.ok(q.totalMinutes <= Math.max(QUEST_LOAD_BUDGET[rank] + 40, q.items.length * 20),
        `${rank}/${n} goals: ${q.totalMinutes}min`);
      assert.ok(q.items.every(i => !i.minutes || i.minutes >= 20));
    }
  }
});

test('quest panel card is fixed 1600x800 for any task count', () => {
  for (const n of [5, 6]) {
    const q = questFor('u', '2026-12-30',
      { xp: 0, game: { goals: GOALS.slice(0, n) } });
    const png = questCardPng({ username: 'mykrwt', lines: q.lines,
      proofNote: q.proofNote, xp: q.xp, rank: q.rank,
      doneFlags: q.items.map((_, i) => i < 2) });
    assert.equal(png.subarray(1, 4).toString(), 'PNG');
    assert.equal(png.readUInt32BE(16), 1600);
    assert.equal(png.readUInt32BE(20), 800);
  }
});

test('partial reward pays per task, bonus on completion, revoke claws back', () => {
  const rec = { xp: 0, game: { goals: GOALS.slice(0, 6) } };
  const q = ensureQuests(rec, 'u', '2026-12-30')[0];
  assert.equal(q.items.length, 8);
  let r;
  for (let i = 0; i < 8; i++) r = completeQuest(rec, '2026-12-30');
  assert.equal(r.complete, true);
  assert.equal(rec.xp, 90);
  assert.equal(rec.game.coins, undefined, 'no coins are paid');
  // Deleting a non-last proof revokes its share + the bonus.
  const first = q.items[0];
  const rev = revokeQuestItem(rec, q, first);
  assert.equal(rev.ok, true);
  assert.equal(q.done, false);
  assert.ok(rec.xp < 90 && rec.xp >= 0);
  assert.equal(rec.game.questsDone, 0);
});

test('caption kind ticks that exact task', () => {
  const rec = { xp: 0, game: { goals: ['study', 'business', 'coding'] } };
  ensureQuests(rec, 'u', '2026-12-30');
  const r = completeQuest(rec, '2026-12-30', 'progress-photo', null, 'coding');
  assert.equal(r.item.kind, 'coding');
});

test('locked goal change applies today if no quest started, tomorrow if started', () => {
  // Staff /quest-change (lockGoals) before anything is done:
  // today's untouched list rebuilds from the new locked goals.
  const fresh = { xp: 0, game: { goals: ['study'], goal: 'study' } };
  ensureQuests(fresh, 'u', '2026-12-30');
  lockGoals(fresh, ['business', 'coding']);
  const rebuilt = ensureQuests(fresh, 'u', '2026-12-30')[0];
  assert.deepEqual(rebuilt.goals, ['business', 'coding']);
  assert.ok(rebuilt.items.some(i => i.kind === 'business'));
  // Once a task is done, today's list is kept and the new locked
  // goals start with tomorrow's quest.
  const started = { xp: 0, game: { goals: ['study'], goal: 'study' } };
  ensureQuests(started, 'u', '2026-12-30');
  completeQuest(started, '2026-12-30', 'progress-photo', 'photo:1');
  lockGoals(started, ['business', 'coding']);
  const kept = ensureQuests(started, 'u', '2026-12-30')[0];
  assert.deepEqual(kept.goals, ['study']);
  assert.equal(kept.items.filter(i => i.done).length, 1);
  const tomorrow = ensureQuests(started, 'u', '2026-12-31')[0];
  assert.deepEqual(tomorrow.goals, ['business', 'coding']);
});

test('goals lock from onboarding roles, mirrors stay in sync', () => {
  // Onboarding role names map to goals (whole-word: "smart" is
  // not art, "language learning" is language, not study too).
  assert.deepEqual(
    goalsFromRoleNames(['Study', 'Gym', 'Smart', 'Language learning']),
    ['study', 'workout', 'language']);
  const rec = { xp: 0, game: {} };
  const locked = lockGoals(rec, ['coding', 'study', 'not-a-goal']);
  assert.deepEqual(locked, ['study', 'coding']); // canonical order, junk dropped
  assert.deepEqual(rec.game.lockedGoals, ['study', 'coding']);
  assert.deepEqual(rec.game.goals, ['study', 'coding']);
  assert.equal(rec.game.goal, 'study');
  assert.deepEqual(activeGoals(rec), ['study', 'coding']);
  assert.equal(rec.game.coins, undefined, 'no starter coins any more');
});

test('old stored quest: coin fields dropped, guild task swapped for a server task', () => {
  // A part-done list from before the simplification keeps its
  // done items, but coins are never paid and an unfinished guild
  // task (guilds are gone) becomes a completable server task.
  const rec = { xp: 10, game: { goals: ['study'], quests: [{
    date: '2026-12-30', xp: 50, coins: 20, partialPay: true,
    items: [
      { kind: 'body', proof: 'progress-photo', text: 'a', done: true,
        paidXp: 8, paidCoins: 3 },
      { kind: 'guild', proof: 'guild', text: 'guild task', done: false },
      { kind: 'study', proof: 'progress-photo', text: 'b', done: false },
      { kind: 'habits', proof: 'progress-photo', text: 'c', done: false },
    ] }] } };
  const q = ensureQuests(rec, 'u', '2026-12-30')[0];
  assert.equal(q.coins, undefined);
  assert.equal(q.items[0].paidCoins, undefined);
  assert.equal(q.items[0].done, true, 'done work stays done');
  assert.equal(q.items.some(i => i.proof === 'guild'), false);
  assert.equal(q.items[1].kind, 'server');
  assert.ok(['help-reply', 'progress-reply', 'focus-25']
    .includes(q.items[1].proof));
});

test('XP is the only currency: reward and quest carry no coins', () => {
  assert.deepEqual(Object.keys(questReward(8)), ['xp']);
  const rec = { xp: 0, game: { goals: ['study'] } };
  const q = ensureQuests(rec, 'u', '2026-12-30')[0];
  assert.equal('coins' in q, false);
  assert.equal('bonusCoins' in q, false);
  const r = completeQuest(rec, '2026-12-30', 'progress-photo', 'photo:x');
  assert.equal(r.ok, true);
  assert.ok(rec.xp > 0);
  assert.equal(rec.game.coins, undefined);
});

test('nonsense help/reply does not count, real text does', () => {
  assert.equal(helpProofOk({ text: 'a a a a a a a a a a', isOwnPost: false }), false);
  assert.equal(helpProofOk({
    text: 'try revising the formula first then solve two easy questions slowly',
    isOwnPost: false }), true);
  assert.equal(replyProofOk({ repliedAuthorId: 'x', userId: 'y',
    text: 'nice nice nice nice' }), false);
  assert.equal(replyProofOk({ repliedAuthorId: 'x', userId: 'y',
    text: 'your handwriting and diagrams look much cleaner today' }), true);
});

test('automod: normal sentences are not links, obfuscated links are', () => {
  assert.equal(hasLink('done. In the morning I will revise'), false);
  assert.equal(hasLink('class 12 is hard. In physics especially'), false);
  assert.equal(hasLink('join example dot com now'), true);
  assert.equal(hasLink('see youtube.com/@me'), true);
  assert.deepEqual(checkContent('hello everyone, good morning'), []);
});
