// Guard (da, 2026-12-31): quest tasks must be real, home-doable
// and provable with one photo. Broken tasks he caught —
// unprovable phone rules, replying in photo-only ﹒progress,
// equipment/access workout tasks, vague tiny habits — must never
// come back, and no task may be trivially short.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GOALS, QUEST_BANK, SERVER_ITEMS, QUEST_LOAD_BUDGET,
  QUEST_PROOF_NOTE, questFor, ensureQuests, completeQuest }
  from '../src/lib/game.js';
import { GOAL_TASKS, bankTaskText } from '../src/lib/questBank.js';

const BANNED = [
  /phone in another room/i, /no phone/i, /phone off/i,
  /phone away/i, /no scrolling/i, /\bphone\b/i, /scrolling/i,
  /reply[^.]*﹒progress/i, /message[^.]*﹒progress/i,
  /dead hang/i, /\bcycle\b/i, /\bswim/i, /\brows?\b/i,
  /lights out/i, /out loud/i, /read aloud/i, /shadow/i,
  /subtitles off/i, /record yourself/i, /postponing, all of it/i,
];

test('no broken task text anywhere in the bank or server items', () => {
  const texts = [];
  for (const g of GOALS) for (const r of Object.keys(QUEST_BANK[g]))
    for (const t of QUEST_BANK[g][r]) texts.push(t.text);
  for (const s of SERVER_ITEMS) texts.push(s.text);
  assert.equal(texts.length, 448 + SERVER_ITEMS.length);
  for (const text of texts) {
    for (const re of BANNED)
      assert.doesNotMatch(text, re, `${re} in: ${text}`);
    // Every bank task ends in something photographable.
    if (!SERVER_ITEMS.some(s => s.text === text))
      assert.match(text, /photo|screenshot/i, text);
  }
  // Workout = full home bodyweight sessions, no equipment.
  for (const action of GOAL_TASKS.workout.actions)
    assert.match(action, /at home|home session/i, action);
  // Habits da liked stay; the broken ones are gone.
  assert.ok(GOAL_TASKS.habits.actions
    .includes('Clean and set up your space for tomorrow'));
});

test('server items are all actually completable and tick', () => {
  assert.deepEqual(SERVER_ITEMS.map(s => s.proof).sort(),
    ['focus-25', 'help-reply', 'progress-photo']);
  assert.ok(!SERVER_ITEMS.some(s => s.proof === 'progress-reply'));
  // The photo server item ticks via proof photo + kind 'server'
  // (the photo-verdict path), exactly one item, paid once.
  const rec = { xp: 0, game: { lockedGoals: ['study'], quests: [{
    date: '2026-12-31', slot: 0, done: false, xp: 50,
    goals: ['study'], partialPay: true,
    items: [
      { kind: 'workout', proof: 'progress-photo', text: 'w', done: false },
      { kind: 'server', proof: 'progress-photo', text: 'plan', done: false },
    ], lines: ['w', 'plan'] }] } };
  const r = completeQuest(rec, '2026-12-31', 'progress-photo',
    'photo:plan', 'server');
  assert.equal(r.ok, true);
  assert.equal(r.item.kind, 'server');
  assert.equal(rec.game.quests[0].items[0].done, false);
});

test('no tiny tasks: floors 30 goal/workout, 20 habits', () => {
  assert.deepEqual(QUEST_LOAD_BUDGET,
    { E: 120, D: 150, C: 180, B: 230, A: 260, S: 310, SS: 360 });
  const xps = [0, 1150, 7030, 33925, 126825, 386080, 1192550];
  for (const xp of xps) for (let n = 1; n <= 8; n++)
    for (let d = 0; d < 7; d++) {
      const date = new Date(Date.UTC(2027, 0, 1 + d))
        .toISOString().slice(0, 10);
      const q = questFor('u', date,
        { xp, game: { lockedGoals: GOALS.slice(0, n) } });
      for (const item of q.items) {
        if (item.kind === 'server') continue;
        const floor = item.kind === 'habits' ? 20 : 30;
        assert.ok(item.minutes >= floor,
          `${q.rank}/${n} goals: ${item.kind} ${item.minutes}min`);
        assert.doesNotMatch(item.text, /\b(5|10|15) minutes total\b/,
          item.text);
      }
    }
  // Scaled text can never shrink below the floor either.
  for (const g of GOALS) {
    const t = QUEST_BANK[g].E[0];
    const text = bankTaskText(t, 5);
    assert.doesNotMatch(text, /\b(5|10|15) minutes\b/, text);
  }
  // Normal 4-task E quest stays around 2 hours of bank tasks.
  const e = questFor('u1', '2026-12-30',
    { xp: 0, game: { goal: 'study' } });
  assert.ok(e.totalMinutes >= 100 && e.totalMinutes <= 130,
    `E bank minutes ${e.totalMinutes}`);
});

test('quest explanation is plain and complete', () => {
  assert.equal(QUEST_PROOF_NOTE,
    'How it works: do each task, then post one proof photo for ' +
    'each photo task in ﹒progress. If the photo matches the task, ' +
    'it ticks and you get XP. Help and focus tasks tick by ' +
    'themselves when you do them. Finish every task for the ' +
    'bonus — no proof, no XP');
});

test('untouched broken list rebuilds, part-done list is kept', () => {
  const brokenItems = [
    { kind: 'workout', proof: 'progress-photo', done: false,
      text: 'Cycle, swim or row — 30 minutes total, no phone' },
    { kind: 'study', proof: 'progress-photo', done: false,
      text: 'Study — 1 hour total, phone in another room' },
    { kind: 'server', proof: 'progress-reply', done: false,
      text: "Reply to someone's progress photo in ﹒progress" },
    { kind: 'habits', proof: 'progress-photo', done: false,
      text: 'Clean and set up your space for tomorrow' },
  ];
  const rec = { xp: 0, game: { lockedGoals: ['study'], quests: [{
    date: '2026-12-31', slot: 0, done: false, xp: 50,
    goals: ['study'], partialPay: true,
    items: structuredClone(brokenItems),
    lines: brokenItems.map(i => i.text) }] } };
  const rebuilt = ensureQuests(rec, 'u', '2026-12-31')[0];
  assert.equal(rebuilt.items.length, 4);
  for (const item of rebuilt.items) {
    assert.notEqual(item.proof, 'progress-reply');
    for (const re of BANNED) assert.doesNotMatch(item.text, re);
  }
  const part = { xp: 0, game: { lockedGoals: ['study'], quests: [{
    date: '2026-12-31', slot: 0, done: false, xp: 50,
    goals: ['study'], partialPay: true,
    items: structuredClone(brokenItems).map((i, ix) =>
      ix === 0 ? { ...i, done: true, paidXp: 8 } : i),
    lines: brokenItems.map(i => i.text) }] } };
  const kept = ensureQuests(part, 'u', '2026-12-31')[0];
  assert.equal(kept.items[0].done, true);
  assert.equal(kept.items[2].proof, 'progress-reply',
    'part-done list keeps its issued items');
});
