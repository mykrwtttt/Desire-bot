import test from 'node:test';
import assert from 'node:assert/strict';
import { rankForLevel, questFor, completeQuest, applyPenalty, awardCoins,
  buyPerk, createGuild, joinGuild, leaveGuild, helpProofOk, replyProofOk } from '../src/lib/game.js';
import { normalizeName, STRUCTURE } from '../src/lib/structure.js';

test('ranks climb slowly, many ranks', () => {
  assert.equal(rankForLevel(0), 'E'); assert.equal(rankForLevel(5), 'D');
  assert.equal(rankForLevel(12), 'C'); assert.equal(rankForLevel(57), 'S');
  assert.equal(rankForLevel(100), 'SS');
});
test('personalized quest is stable per day and uses goal task', () => {
  const rec = { game: { goal: 'study', task: 'physics ch 9' } };
  const a = questFor('u1', '2026-12-30', rec), b = questFor('u1', '2026-12-30', rec);
  assert.deepEqual(a, b); assert.ok(a.xp > 0);
});
test('quest reward once only, penalty once only', () => {
  const rec = { xp: 100, game: { goal: 'habits' } };
  rec.game.quest = questFor('u1', '2026-12-30', rec);
  assert.equal(completeQuest(rec, '2026-12-30').ok, true);
  assert.equal(completeQuest(rec, '2026-12-30').ok, false);
  const rec2 = { xp: 10, game: { quest: { date: '2026-12-29', done: false } } };
  assert.equal(applyPenalty(rec2, '2026-12-30').ok, true);
  assert.equal(rec2.xp, 0);
  assert.equal(applyPenalty(rec2, '2026-12-30').ok, false);
});
test('coins cooldown and shop', () => {
  const rec = {};
  assert.equal(awardCoins(rec, 'bump', 1000).ok, true);
  assert.equal(awardCoins(rec, 'bump', 2000).ok, false);
  assert.equal(buyPerk(rec, 'bio', 'hi').ok, false); // only 10 coins
  rec.game.coins = 150;
  assert.equal(buyPerk(rec, 'bio', 'boards 2027').ok, true);
  assert.equal(rec.game.card.bio, 'boards 2027');
  assert.equal(buyPerk(rec, 'photo', 'http://x').ok, false);
});
test('guild create join leave, one guild only', () => {
  const db = { users: {}, guilds: {} };
  const a = {}, b = {};
  assert.equal(createGuild(db, 'u1', 'Night Owls', a).ok, true);
  assert.equal(createGuild(db, 'u1', 'Other', a).ok, false);
  assert.equal(joinGuild(db, 'u2', 'night owls', b).ok, true);
  assert.equal(leaveGuild(db, 'u1', a).ok, true);
  assert.equal(db.guilds['night owls'].leader, 'u2');
});
test('anti-cheat proof rules', () => {
  assert.equal(helpProofOk({ words: 3, isOwnPost: false }), false);
  assert.equal(helpProofOk({ words: 9, isOwnPost: true }), false);
  assert.equal(helpProofOk({ words: 9, isOwnPost: false }), true);
  assert.equal(replyProofOk({ repliedAuthorId: 'u1', userId: 'u1' }), false);
});
test('emoji channel names normalize, quest channel in structure', () => {
  assert.equal(normalizeName('📜・rules'), 'rules');
  const names = STRUCTURE.flatMap(g => g.channels.map(c => c.name));
  assert.ok(names.includes('quest') && names.includes('guilds'));
  assert.equal(new Set(names).size, names.length);
});
import { nicknameWithRank } from '../src/lib/game.js';
test('nickname bracket rank clear', () => {
  assert.equal(nicknameWithRank('mykrwt', 'E'), 'mykrwt [E Rank]');
  assert.equal(nicknameWithRank('mykrwt [E Rank]', 'S'), 'mykrwt [S Rank]');
});
import { GOALS, QUEST_DB, tipForDay } from '../src/lib/game.js';
import { welcomeCardPng, hunterCardPng, shopCardPng, guildCardPng } from '../src/lib/playerCard.js';
test('quest buttons 12 goals, quest db every goal x rank, cards render', () => {
  assert.equal(GOALS.length, 16);
  for (const g of GOALS) for (const r of ['E','D','C','B','A','S','SS'])
    assert.equal(QUEST_DB[g][r].length, 3);
  assert.ok(tipForDay('2026-12-30').startsWith('Tip:'));
  assert.equal(welcomeCardPng('mykrwt').subarray(1,4).toString(), 'PNG');
  assert.equal(hunterCardPng({username:'mykrwt',level:5,rank:'D'}).subarray(1,4).toString(), 'PNG');
});

test('quest button acknowledges before slow work, shop/guild cards render', async () => {
  const game = (await import('../src/modules/game.js')).default;
  const order = [];
  const rec = {};
  const ctx = { user: () => rec, save: () => order.push('save'),
    getDb: () => ({ users: {} }) };
  const ix = { customId: 'quest:goal:exam', user: { id: 'u9', username: 'mykrwt' },
    member: null,
    deferReply: async () => order.push('defer'),
    editReply: async (p) => { order.push('edit'); assert.ok(p.files[0].attachment.length > 1000); } };
  assert.equal(await game.onButton(ix, ctx), true);
  assert.deepEqual(order.slice(0, 2), ['defer', 'save']);
  assert.equal(rec.game.goal, 'exam');
  assert.equal(shopCardPng({ coins: 50, items: [{ name: 'Card bio', price: 100 }] }).subarray(1,4).toString(), 'PNG');
  assert.equal(guildCardPng({ name: 'Night Owls', members: 3, xp: 900 }).subarray(1,4).toString(), 'PNG');
});

import { shopPayload, leaderboardPayload, guildPayload } from '../src/lib/systemPages.js';
test('system pages: fixed header + page image, arrows, purchase per item', async () => {
  const ctx = { embed: (t, d, o = {}) => ({ title: t, description: d, ...o }),
    buttons: (...r) => r,
    client: { users: { cache: new Map([['u1', { username: 'mykrwt' }]]),
      fetch: async (id) => ({ username: id }) } } };
  const shop1 = shopPayload(ctx, 120, 0), shop2 = shopPayload(ctx, 120, 1);
  assert.equal(shop1.files[0].name, 'header.png');
  assert.equal(shop1.files[1].attachment.subarray(1, 4).toString(), 'PNG');
  assert.equal(shop1.components[0][0].label, 'Purchase Card bio');
  assert.equal(shop2.components[0][0].label, 'Purchase Card photo');
  const db = { users: { u1: { xp: 5607 }, u2: { xp: 10 }, u3: { xp: 5 }, u4: { xp: 1 } } };
  const lb2 = await leaderboardPayload(ctx, db, 'u1', 1);
  assert.equal(lb2.components[0][1].label, 'Page 2 of 2');
  const gp = await guildPayload(ctx, db,
    { name: 'Night Owls', leader: 'u1', members: ['u1', 'u2'] }, 0);
  assert.equal(gp.files[1].name, 'page.png');
});
