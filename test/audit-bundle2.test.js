// Audit bundle 2 (da, 2026-12-30): quest scaling 4-8 tasks,
// load budget, partial reward + revoke, guild suite, coin sink,
// proof quality, automod false positives.
import test from 'node:test';
import assert from 'node:assert/strict';
import { questFor, questTaskCount, questReward, ensureQuests,
  completeQuest, revokeQuestItem, toggleGoal, startGoals,
  buyPerk, setPerkValue, ownedPerks, createGuild, joinGuild,
  leaveGuild, renameGuild, kickGuildMember,
  transferGuild, deleteGuild, guildXp, guildLeaderboard,
  helpProofOk, replyProofOk, GOALS, QUEST_LOAD_BUDGET } from '../src/lib/game.js';
import { xpForLevel } from '../src/lib/xp.js';
import { hasLink, checkContent } from '../src/lib/automod.js';
import { questCardPng } from '../src/lib/playerCard.js';

test('more goals = more tasks up to 8, reward grows', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 16].map(questTaskCount),
    [4, 4, 5, 6, 7, 8, 8]);
  assert.deepEqual(questReward(4), { xp: 50, coins: 20 });
  assert.deepEqual(questReward(8), { xp: 90, coins: 40 });
  for (const n of [1, 3, 5, 6, 16]) {
    const q = questFor('u', '2026-12-30',
      { xp: 0, game: { goals: GOALS.slice(0, n) } });
    assert.equal(q.items.length, questTaskCount(n), `${n} goals`);
    assert.equal(q.items.filter(i => i.kind === 'server').length, 1);
    assert.equal(new Set(q.items.map(i => i.text)).size, q.items.length);
  }
  // Every picked goal appears within 3 days even at 16 goals.
  const seen = new Set();
  for (let d = 0; d < 3; d++) {
    const date = new Date(Date.UTC(2027, 0, 1 + d))
      .toISOString().slice(0, 10);
    questFor('u', date, { xp: 0, game: { goals: [...GOALS] } })
      .items.forEach(i => seen.add(i.kind));
  }
  for (const g of GOALS.filter(g => g !== 'fitness'))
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
      proofNote: q.proofNote, xp: q.xp, coins: q.coins, rank: q.rank,
      doneFlags: q.items.map((_, i) => i < 2) });
    assert.equal(png.subarray(1, 4).toString(), 'PNG');
    assert.equal(png.readUInt32BE(16), 1600);
    assert.equal(png.readUInt32BE(20), 800);
  }
});

test('partial reward pays per task, bonus on completion, revoke claws back', () => {
  const rec = { xp: 0, game: { goals: GOALS.slice(0, 6), coins: 0 } };
  const q = ensureQuests(rec, 'u', '2026-12-30')[0];
  assert.equal(q.items.length, 8);
  let r;
  for (let i = 0; i < 8; i++) r = completeQuest(rec, '2026-12-30');
  assert.equal(r.complete, true);
  assert.equal(rec.xp, 90); assert.equal(rec.game.coins, 40);
  // Deleting a non-last proof revokes its share + the bonus.
  const first = q.items[0];
  const rev = revokeQuestItem(rec, q, first);
  assert.equal(rev.ok, true);
  assert.equal(q.done, false);
  assert.ok(rec.xp < 90 && rec.xp >= 0);
  assert.equal(rec.game.questsDone, 0);
});

test('caption kind ticks that exact task', () => {
  const rec = { xp: 0, game: { goals: ['study', 'chess', 'coding'] } };
  ensureQuests(rec, 'u', '2026-12-30');
  const r = completeQuest(rec, '2026-12-30', 'progress-photo', null, 'coding');
  assert.equal(r.item.kind, 'coding');
});

test('goal change applies today if no quest started, tomorrow if started', () => {
  const fresh = { xp: 0, game: { goals: ['study'], goal: 'study' } };
  const r1 = toggleGoal(fresh, 'chess', '2026-12-30');
  assert.equal(r1.from, '2026-12-30');
  const started = { xp: 0, game: { goals: ['study'], goal: 'study' } };
  ensureQuests(started, 'u', '2026-12-30');
  const r2 = toggleGoal(started, 'chess', '2026-12-30');
  assert.equal(r2.from, '2026-12-31');
});

test('starter coins once on first Start', () => {
  const rec = { xp: 0, game: { draftGoals: ['study'], coins: 0 } };
  startGoals(rec);
  assert.equal(rec.game.coins, 50);
});

test('guild suite: lookalike, waitlist, switch, rename, kick, transfer, delete, fair XP', () => {
  const db = { users: {}, guilds: {} };
  const mk = (id, xp = 0) => (db.users[id] = { xp, game: {} });
  const a = mk('a', 1000), b = mk('b', 500), c = mk('c');
  assert.equal(createGuild(db, 'a', 'Night Owls', a).ok, true);
  assert.equal(createGuild(db, 'b', 'Night0wls', b).reason, 'name-taken');
  assert.equal(joinGuild(db, 'b', 'night owls', b).ok, true);
  // Fair XP: pre-join XP does not count.
  assert.equal(guildXp(db, db.guilds['night owls']), 0);
  a.xp += 100; b.xp += 50;
  assert.equal(guildXp(db, db.guilds['night owls']), 150);
  assert.equal(guildLeaderboard(db)[0].guild.name, 'Night Owls');
  // Rename by leader only, members follow.
  assert.equal(renameGuild(db, 'b', 'Day Owls', b).reason, 'leader-only');
  assert.equal(renameGuild(db, 'a', 'Day Owls', a).ok, true);
  assert.equal(b.game.guild, 'day owls');
  // Transfer + kick.
  assert.equal(transferGuild(db, 'a', 'b', a).ok, true);
  assert.equal(kickGuildMember(db, 'b', 'a', b).ok, true);
  assert.equal(a.game.guild, null);
  // One guild at a time: joining another while in one is blocked
  // (da, 2026-12-30) — leave first, then join.
  createGuild(db, 'c', 'Solo Club', c);
  joinGuild(db, 'a', 'solo club', a);
  const blocked = joinGuild(db, 'a', 'day owls', a);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'already-in-other');
  assert.equal(blocked.current, 'Solo Club');
  assert.equal(joinGuild(db, 'a', 'solo club', a).reason,
    'already-in-that');
  leaveGuild(db, 'a', a);
  // Waitlist on full guild, promoted on leave.
  const full = db.guilds['day owls'];
  full.members = Array.from({ length: 30 }, (_, i) => `m${i}`);
  full.members[0] = 'b';
  const d = mk('d');
  const wait = joinGuild(db, 'd', 'day owls', d);
  assert.equal(wait.reason, 'full'); assert.equal(wait.position, 1);
  leaveGuild(db, 'b', b);
  assert.equal(d.game.guild, 'day owls', 'waitlist promoted');
  // Delete by leader frees members.
  const e = mk('e');
  createGuild(db, 'e', 'Temp Guild', e);
  assert.equal(deleteGuild(db, 'e', e).ok, true);
  assert.equal(e.game.guild, null);
});

test('prestige sink + removing a perk keeps ownership', () => {
  const rec = { xp: 0, game: { coins: 2000, card: {} } };
  buyPerk(rec, 'bio', 'hello');
  assert.equal(setPerkValue(rec, 'bio', '').removed, true);
  assert.ok(ownedPerks(rec).some(p => p.id === 'bio'),
    'still owned after removal');
  const again = buyPerk(rec, 'bio', 'back again');
  assert.equal(again.alreadyOwned, true);
  assert.equal(rec.game.coins, 1900, 'no re-charge');
  const p1 = buyPerk(rec, 'prestige', 'star');
  const p2 = buyPerk(rec, 'prestige', 'star');
  assert.equal(p1.prestige, 1); assert.equal(p2.prestige, 2);
  assert.equal(rec.game.coins, 900);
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
