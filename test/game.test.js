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

// 2026-12-29 port onto quest/shop v2: progress-photo-only message XP
// (chat no XP, quest rewards kept), ranks card, leaderboard/shop
// pagination header reuse. One merged block.
import { isProgressXpPost, XP_DAILY_GAIN_CAP } from '../src/lib/xp.js';
import { reuseHeader } from '../src/lib/systemPages.js';
import levelsModule from '../src/modules/levels.js';
import { ranksText, findRanksChannel, RANKS_TITLE } from '../src/modules/ranks.js';
test('progress-photo XP + ranks card + header-reuse pagination', async () => {
  const photo = { name: 'win.png', size: 10, contentType: 'image/png' };
  assert.equal(XP_DAILY_GAIN_CAP, 40);
  assert.equal(isProgressXpPost({ inProgress: true, attachments: [photo] }), true);
  assert.equal(isProgressXpPost({ inProgress: false, attachments: [photo] }), false);
  assert.equal(isProgressXpPost({ inProgress: true, attachments: [] }), false);
  assert.equal(isProgressXpPost({ inProgress: true,
    attachments: [{ name: 'clip.mp4', contentType: 'video/mp4' }] }), false);

  const rec = { xp: 0, lastXpAt: 0 };
  const ctx = { config: { xpCooldownSec: 60, xpMin: 15, xpMax: 25 },
    user: () => rec, save: () => {}, embed: (t, d) => ({ title: t, description: d }),
    SEP: '━'.repeat(12), roleOf: () => null, channelOf: () => null,
    channelId: (g, k) => ({ progress: 'p1', chat: 'c1' })[k] || '' };
  const msg = (channelId, attachments, content = 'did the work today') => ({
    author: { id: 'u1', username: 'u1', displayAvatarURL: () => 'x' },
    member: null, guild: {}, channel: { id: channelId, parentId: null },
    content, attachments: new Map(attachments.map((a, i) => [String(i), a])) });
  await levelsModule.onMessage(msg('c1', []), ctx);
  assert.equal(rec.xp, 0); // chat: no XP
  await levelsModule.onMessage(msg('c1', [photo]), ctx);
  assert.equal(rec.xp, 0); // chat photo: no XP
  await levelsModule.onMessage(msg('p1', []), ctx);
  assert.equal(rec.xp, 0); // progress text-only: no XP
  await levelsModule.onMessage(msg('p1', [photo], ''), ctx);
  assert.ok(rec.xp >= 15 && rec.xp <= 25); // progress photo: XP
  const after = rec.xp;
  await levelsModule.onMessage(msg('p1',
    [{ name: 'win2.png', size: 11, contentType: 'image/png' }], ''), ctx);
  assert.equal(rec.xp, after); // 60s cooldown

  // Pagination: page change reuses header attachment, only page.png new.
  const pageCtx = { embed: (t, d, o = {}) => ({ title: t, description: d, ...o }),
    buttons: (...r) => r,
    client: { users: { cache: new Map(), fetch: async (id) => ({ username: id }) } } };
  const existing = { attachments: new Map([
    ['h1', { id: 'h1', name: 'header.png', url: 'https://cdn/header.png' }],
    ['p9', { id: 'p9', name: 'page.png', url: 'https://cdn/page.png' }]]) };
  const reuse = reuseHeader(existing);
  assert.deepEqual(reuse, { id: 'h1', url: 'https://cdn/header.png' });
  assert.equal(reuseHeader(null), null);
  const shopPage2 = shopPayload(pageCtx, 120, 1, { reuseHeader: reuse });
  assert.deepEqual(shopPage2.attachments, [{ id: 'h1' }]);
  assert.deepEqual(shopPage2.files.map(f => f.name), ['page.png']);
  assert.equal(shopPage2.embeds[0].image, 'attachment://header.png');
  const db = { users: { u1: { xp: 5607 }, u2: { xp: 10 }, u3: { xp: 5 }, u4: { xp: 1 } } };
  const lbPage2 = await leaderboardPayload(pageCtx, db, 'u1', 1, { reuseHeader: reuse });
  assert.deepEqual(lbPage2.attachments, [{ id: 'h1' }]);
  assert.deepEqual(lbPage2.files.map(f => f.name), ['page.png']);
  const lbFirst = await leaderboardPayload(pageCtx, db, 'u1', 0);
  assert.deepEqual(lbFirst.files.map(f => f.name), ['header.png', 'page.png']);
  assert.equal(lbFirst.attachments, undefined);

  // Ranks card: quest-aware, hunter ranks, chat no XP, ﹒ranks lookup.
  const text = ranksText(k => '#' + k, '━'.repeat(12),
    { xpMin: 15, xpMax: 25, xpCooldownSec: 60 });
  assert.match(text, /Chat gives \*\*no XP\*\*/);
  assert.match(text, /daily quest\*\* — quest rewards give \*\*XP \+ 20 coins\*\*/);
  assert.match(text, /Rank D\*\* — level 5 · 1,150 XP total/);
  assert.match(text, /Rank SS\*\* — level 85/);
  assert.match(text, /@lvl 10/);
  assert.ok(text.length <= 4096);
  assert.equal(RANKS_TITLE, 'Ranks');
  const ranksCh = { id: 'r1', name: '﹒ranks', isTextBased: () => true };
  const guild = { channels: { cache: new Map(
    [['r1', ranksCh], ['c1', { id: 'c1', name: 'chat', isTextBased: () => true }]]) } };
  assert.equal(findRanksChannel(guild, { channelOf: () => null }), ranksCh);
  assert.equal(findRanksChannel({ channels: { cache: new Map() } },
    { channelOf: () => null }), null);
});
