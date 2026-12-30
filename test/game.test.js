import test from 'node:test';
import assert from 'node:assert/strict';
import { rankForLevel, questFor, completeQuest, applyPenalty, awardCoins,
  buyPerk, createGuild, joinGuild, leaveGuild, renameGuild,
  deleteGuild, kickGuildMember, transferGuild, guildInviteBlock,
  guildInviteState, GUILD_INVITE_TTL_MS,
  helpProofOk, replyProofOk } from '../src/lib/game.js';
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
  rec.game.quests = [questFor('u1', '2026-12-30', rec)];
  assert.equal(completeQuest(rec, '2026-12-30').complete, false);
  completeQuest(rec, '2026-12-30');
  completeQuest(rec, '2026-12-30');
  assert.equal(completeQuest(rec, '2026-12-30').complete, true);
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
test('guild guards: every blocked case has a clear reason', () => {
  const db = { users: {}, guilds: {} };
  const mk = (id) => (db.users[id] = { xp: 0, game: {} });
  const a = mk('a'), b = mk('b'), c = mk('c'), d = mk('d');
  createGuild(db, 'a', 'Night Owls', a);
  createGuild(db, 'c', 'Solo Club', c);
  // Already in a guild: create another / join another / rejoin own.
  let r = createGuild(db, 'a', 'Second Guild', a);
  assert.equal(r.reason, 'already-in-other');
  assert.equal(r.current, 'Night Owls');
  r = joinGuild(db, 'a', 'solo club', a);
  assert.equal(r.reason, 'already-in-other');
  assert.equal(r.current, 'Night Owls');
  assert.equal(joinGuild(db, 'a', 'night owls', a).reason,
    'already-in-that');
  assert.equal(joinGuild(db, 'b', 'nope guild', b).reason, 'not-found');
  // Invite blocks: same guild, other guild, full guild, free member.
  joinGuild(db, 'b', 'night owls', b);
  const owls = db.guilds['night owls'];
  assert.equal(guildInviteBlock(db, owls, 'b').reason,
    'already-in-that');
  r = guildInviteBlock(db, owls, 'c');
  assert.equal(r.reason, 'already-in-other');
  assert.equal(r.current, 'Solo Club');
  assert.equal(guildInviteBlock(db, owls, 'd'), null);
  owls.members = Array.from({ length: 5 }, (_, i) => `m${i}`);
  owls.members[0] = 'a'; owls.members[1] = 'b';
  assert.equal(guildInviteBlock(db, owls, 'd').reason, 'full');
  r = joinGuild(db, 'd', 'night owls', d);
  assert.equal(r.reason, 'full'); assert.equal(r.position, 1);
  owls.members = ['a', 'b'];
  // Not in a guild / not leader / self / non-member.
  assert.equal(leaveGuild(db, 'd', d).reason, 'not-in-guild');
  assert.equal(renameGuild(db, 'd', 'New Name', d).reason,
    'not-in-guild');
  assert.equal(deleteGuild(db, 'd', d).reason, 'not-in-guild');
  assert.equal(kickGuildMember(db, 'd', 'a', d).reason, 'not-in-guild');
  assert.equal(transferGuild(db, 'd', 'a', d).reason, 'not-in-guild');
  r = renameGuild(db, 'b', 'Day Owls', b);
  assert.equal(r.reason, 'leader-only');
  assert.equal(r.guildName, 'Night Owls');
  assert.equal(deleteGuild(db, 'b', b).reason, 'leader-only');
  assert.equal(kickGuildMember(db, 'b', 'a', b).reason, 'leader-only');
  assert.equal(transferGuild(db, 'b', 'a', b).reason, 'leader-only');
  assert.equal(kickGuildMember(db, 'a', 'a', a).reason,
    'cannot-kick-self');
  assert.equal(transferGuild(db, 'a', 'a', a).reason,
    'cannot-transfer-self');
  assert.equal(kickGuildMember(db, 'a', 'c', a).reason, 'not-member');
  assert.equal(transferGuild(db, 'a', 'c', a).reason, 'not-member');
});

test('guild invite button states: expired/accepted/declined/etc', () => {
  const db = { users: {}, guilds: {}, guildInvites: {} };
  const mk = (id) => (db.users[id] = { xp: 0, game: {} });
  const a = mk('a'), b = mk('b'), c = mk('c');
  createGuild(db, 'a', 'Night Owls', a);
  createGuild(db, 'c', 'Solo Club', c);
  const inv = (over = {}) => ({ guildKey: 'night owls',
    guildName: 'Night Owls', inviterId: 'a', inviteeId: 'b',
    createdAt: Date.now(), status: 'pending', ...over });
  assert.equal(guildInviteState(db, null, 'b', b).reason,
    'invite-not-found');
  assert.equal(guildInviteState(db, inv(), 'a', a).reason,
    'not-invitee');
  assert.equal(guildInviteState(db,
    inv({ status: 'accepted' }), 'b', b).reason, 'invite-accepted');
  assert.equal(guildInviteState(db,
    inv({ status: 'declined' }), 'b', b).reason, 'invite-declined');
  assert.equal(guildInviteState(db,
    inv({ createdAt: Date.now() - GUILD_INVITE_TTL_MS - 1 }),
    'b', b).reason, 'invite-expired');
  assert.equal(guildInviteState(db,
    inv({ guildKey: 'gone guild', guildName: 'Gone' }), 'b', b)
    .reason, 'guild-gone');
  // Invitee in another guild / already in this guild / free.
  b.game.guild = 'solo club';
  let r = guildInviteState(db, inv(), 'b', b);
  assert.equal(r.reason, 'already-in-other');
  assert.equal(r.current, 'Solo Club');
  b.game.guild = 'night owls';
  assert.equal(guildInviteState(db, inv(), 'b', b).reason,
    'already-in-that');
  b.game.guild = null;
  assert.equal(guildInviteState(db, inv(), 'b', b).ok, true);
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
  assert.ok(names.includes('quest') && names.includes('guild') && !names.includes('guilds'));
  assert.equal(new Set(names).size, names.length);
});
import { nicknameWithRank } from '../src/lib/game.js';
test('nickname bracket rank clear', () => {
  assert.equal(nicknameWithRank('mykrwt', 'E'), 'mykrwt [E Rank]');
  assert.equal(nicknameWithRank('mykrwt [E Rank]', 'S'), 'mykrwt [S Rank]');
});
import { GOALS, QUEST_DB } from '../src/lib/game.js';
import { welcomeCardPng, hunterCardPng } from '../src/lib/playerCard.js';
test('quest buttons 12 goals, quest db every goal x rank, cards render', () => {
  assert.equal(GOALS.length, 16);
  for (const g of GOALS) for (const r of ['E','D','C','B','A','S','SS'])
    assert.equal(QUEST_DB[g][r].length, 8);
  assert.equal(welcomeCardPng('mykrwt').subarray(1,4).toString(), 'PNG');
  assert.equal(hunterCardPng({username:'mykrwt',level:5,rank:'D'}).subarray(1,4).toString(), 'PNG');
});

test('quest button acknowledges before slow work', async () => {
  const game = (await import('../src/modules/game.js')).default;
  const order = [];
  const rec = {};
  const ctx = { user: () => rec, save: () => order.push('save'),
    buttons: (...rows) => rows,
    embed: (t, d, o = {}) => ({ title: t, description: d, ...o }),
    getDb: () => ({ users: {} }) };
  let legacyReply = null;
  const ix = { customId: 'quest:goal:exam', user: { id: 'u9', username: 'mykrwt' },
    member: null,
    reply: async (p) => { legacyReply = p; },
    deferUpdate: async () => order.push('defer'),
    editReply: async (p) => { order.push('edit'); } };
  assert.equal(await game.onButton(ix, ctx), true);
  // Owner-less legacy buttons are dead: nothing toggles.
  assert.match(JSON.stringify(legacyReply), /old quest card/);
  assert.deepEqual(rec.game?.draftGoals || [], []);
});

import { shopPayload, leaderboardPayload, guildPayload } from '../src/lib/systemPages.js';
test('system pages: da panels, arrows, purchase per item', async () => {
  const ctx = { embed: (t, d, o = {}) => ({ title: t, description: d, ...o }),
    buttons: (...r) => r,
    client: { users: { cache: new Map([['u1', { username: 'mykrwt' }]]),
      fetch: async (id) => ({ username: id }) } } };
  const shop1 = await shopPayload(ctx, 120, 0, { ownerId: 'u1', owned: ['bio'] });
  const shop2 = await shopPayload(ctx, 120, 1, { ownerId: 'u1' });
  assert.equal(shop1.files[0].name, 'shop.png'); // purple frame card
  assert.equal(shop1.files[0].attachment.subarray(1, 4).toString(), 'PNG');
  assert.equal(shop1.components[0][0].label, 'Edit Card bio (free)');
  assert.equal(shop1.components[0][0].customId, 'shop:buy:bio:u1');
  assert.equal(shop2.components[0][0].label, 'Purchase Card ring');
  assert.equal(shop1.embeds[0].image, 'attachment://shop.png');
  assert.match(shop1.embeds[0].footer, /Your coins: 120/);
  const db = { users: Object.fromEntries(Array.from({ length: 7 },
    (_, i) => [`u${i + 1}`, { xp: 100 - i }])) };
  const lb2 = await leaderboardPayload(ctx, db, 'u1', 1);
  assert.equal(lb2.components[0][1].label, 'Page 2 of 2'); // 5 rows/page
  assert.deepEqual(lb2.files.map(f => f.name), ['leaderboard.png']);
  assert.equal(lb2.embeds[0].image, 'attachment://leaderboard.png');
  const gp = await guildPayload(ctx, db,
    { name: 'Night Owls', leader: 'u1', members: ['u1', 'u2'] });
  assert.deepEqual(gp.files.map(f => f.name), ['guild-info.png']);
  assert.equal(gp.embeds[0].image, 'attachment://guild-info.png');
});

// 2026-12-29 port onto quest/shop v2: progress-photo-only message XP
// (chat no XP, quest rewards kept), ranks card, leaderboard/shop
// pagination header reuse. One merged block.
import { isProgressXpPost, XP_DAILY_GAIN_CAP } from '../src/lib/xp.js';
import levelsModule from '../src/modules/levels.js';
import { findRanksChannel } from '../src/modules/ranks.js';
test('progress-photo XP + ranks card + panel pagination', async () => {
  const photo = { name: 'win.png', size: 50000, contentType: 'image/png' };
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
  assert.equal(rec.xp, 0); // first photo: streak only, no XP yet
  for (let i = 2; i <= 4 && !rec.xp; i++) {
    rec.lastXpAt = 0;
    await levelsModule.onMessage(msg('p1',
      [{ name: `win${i}.png`, size: 50000 + i, contentType: 'image/png' }], ''), ctx);
  }
  assert.ok(rec.xp >= 15 && rec.xp <= 25); // hidden payout point reached
  const after = rec.xp;
  await levelsModule.onMessage(msg('p1',
    [{ name: 'win2.png', size: 11, contentType: 'image/png' }], ''), ctx);
  assert.equal(rec.xp, after); // 60s cooldown

  // Panel pagination (2026-12-30): one embed image per page,
  // old attachment cleared on edit, no header hosting/storage.
  const pageCtx = { embed: (t, d, o = {}) => ({ title: t, description: d, ...o }),
    buttons: (...r) => r,
    client: { users: { cache: new Map(), fetch: async (id) => ({ username: id }) } } };
  const shopPage2 = await shopPayload(pageCtx, 120, 1, { ownerId: 'u1' });
  assert.deepEqual(shopPage2.attachments, []);
  assert.deepEqual(shopPage2.files.map(f => f.name), ['shop.png']);
  assert.equal(shopPage2.embeds[0].image, 'attachment://shop.png');
  const db = { users: Object.fromEntries(Array.from({ length: 7 },
    (_, i) => [`u${i + 1}`, { xp: 100 - i }])) };
  const lbPage2 = await leaderboardPayload(pageCtx, db, 'u1', 1);
  assert.deepEqual(lbPage2.attachments, []);
  assert.deepEqual(lbPage2.files.map(f => f.name), ['leaderboard.png']);
  assert.match(lbPage2.embeds[0].footer, /Your position: #1 of 7/);
  const guildInfo = await guildPayload(pageCtx, db,
    { name: 'Night Owls', leader: 'u1', members: ['u1', 'u2'] });
  assert.deepEqual(guildInfo.files.map(f => f.name), ['guild-info.png']);
  assert.deepEqual(guildInfo.components, []);

  // Ranks channel lookup (announcements only, no pinned card).
  const ranksCh = { id: 'r1', name: '﹒ranks', isTextBased: () => true };
  const guild = { channels: { cache: new Map(
    [['r1', ranksCh], ['c1', { id: 'c1', name: 'chat', isTextBased: () => true }]]) } };
  assert.equal(findRanksChannel(guild, { channelOf: () => null }), ranksCh);
  assert.equal(findRanksChannel({ channels: { cache: new Map() } },
    { channelOf: () => null }), null);
});

// 2026-12-30 (da): ONE quest card a day with a mixed DO THIS
// list; +50 XP / +20 coins total, paid once when the whole list
// is done. Progress photos level up only once per IST day.
import { QUEST_DAILY_CAP, questsFor, ensureQuests } from '../src/lib/game.js';
import { applyProgressXp, progressXpCapped, xpForLevel } from '../src/lib/xp.js';
test('one daily list, reward once when all done; progress level-up once a day', () => {
  assert.equal(QUEST_DAILY_CAP, 1);
  const rec = { xp: 0, game: { goal: 'study', coins: 0, questsDone: 0 } };
  const quests = ensureQuests(rec, 'u1', '2026-12-30');
  assert.equal(quests.length, 1);
  const q = quests[0];
  assert.equal(q.items.length, 4);
  assert.equal(q.lines.length, 4);
  assert.deepEqual(questsFor('u1', '2026-12-30',
    { xp: 0, game: { goal: 'study' } })[0].items.map(i => i.proof),
    q.items.map(i => i.proof)); // stable all day
  // Each finished task pays its share; the last pays the bonus.
  const r1 = completeQuest(rec, '2026-12-30', 'progress-photo');
  assert.equal(r1.ok, true); assert.equal(r1.complete, false);
  assert.equal(r1.xp, 8); assert.equal(rec.xp, 8);
  assert.equal(completeQuest(rec, '2026-12-30', 'progress-photo').doneCount, 2);
  assert.equal(completeQuest(rec, '2026-12-30', 'progress-photo').doneCount, 3);
  // Fourth photo has no item left to complete.
  assert.equal(completeQuest(rec, '2026-12-30', 'progress-photo').ok, false);
  const serverProof = q.items[2].proof;
  const r3 = completeQuest(rec, '2026-12-30', serverProof);
  assert.equal(r3.complete, true);
  assert.equal(r3.xp, 26); assert.equal(r3.coins, 11);
  assert.equal(r3.totalXp, 50); assert.equal(r3.totalCoins, 20);
  assert.equal(rec.xp, 50); assert.equal(rec.game.coins, 20);
  assert.equal(completeQuest(rec, '2026-12-30').reason, 'all-done');
  assert.equal(rec.xp, 50); // reward paid once only
  // Goal switch cannot farm a second reward: done list is kept.
  rec.game.goal = 'chess';
  assert.equal(ensureQuests(rec, 'u1', '2026-12-30',
    { regenerate: true })[0].done, true);
  // Penalty: only when no item of the day was done.
  const lazy = { xp: 100, game: { goal: 'habits', coins: 0,
    quests: [{ date: '2026-12-28', items: [{ text: 'x', proof: 'guild', done: true }] }] } };
  ensureQuests(lazy, 'u2', '2026-12-29');
  assert.equal(applyPenalty(lazy, '2026-12-30').ok, true);
  assert.equal(lazy.xp, 80);
  const partial = { xp: 100, game: { goal: 'habits', coins: 0 } };
  ensureQuests(partial, 'u3', '2026-12-29');
  completeQuest(partial, '2026-12-29', 'progress-photo');
  assert.equal(applyPenalty(partial, '2026-12-30').ok, false);

  // Progress XP: pays until the first progress level-up of the day.
  const p = { xp: xpForLevel(1) - 10 }; // 10 XP below level 1
  const g0 = applyProgressXp(p, '2026-12-30', 25, { rand: () => 0 });
  assert.equal(g0.waiting, true); assert.equal(g0.xp, 0);
  assert.equal(p.xp, xpForLevel(1) - 10); // first photo pays nothing
  const g1 = applyProgressXp(p, '2026-12-30', 25);
  assert.equal(g1.ok, true); assert.equal(g1.levelledUp, true);
  assert.equal(p.xp, xpForLevel(1) + 15); // levelling gain pays in full
  assert.equal(progressXpCapped(p, '2026-12-30'), true);
  const g2 = applyProgressXp(p, '2026-12-30', 25);
  assert.equal(g2.ok, false); assert.equal(p.xp, xpForLevel(1) + 15);
  // Quest XP still pays and can level up again the same day.
  p.game = { goal: 'study', coins: 0, questsDone: 0 };
  ensureQuests(p, 'u4', '2026-12-30');
  completeQuest(p, '2026-12-30', 'progress-photo');
  completeQuest(p, '2026-12-30', 'progress-photo');
  completeQuest(p, '2026-12-30', 'progress-photo');
  const server = p.game.quests[0].items[2].proof;
  assert.equal(completeQuest(p, '2026-12-30', server).complete, true);
  assert.ok(p.xp > xpForLevel(1) + 15);
  // Next IST day: progress XP works again.
  assert.equal(progressXpCapped(p, '2026-12-31'), false);
  assert.equal(applyProgressXp(p, '2026-12-31', 20,
    { rand: () => 0 }).waiting, true);
  assert.equal(applyProgressXp(p, '2026-12-31', 20).xp, 20);
});

// 2026-12-30 (da): one card, mixed DO THIS list of 4 real
// tasks — body item, goal/study bank item, one server-activity
// item, one more bank task from another area. Proof is a small
// note under the list, never a list task. No goal label or
// quest-count text on the card.
import { SERVER_ITEMS, EXTRA_GOALS, QUEST_PROOF_NOTE } from '../src/lib/game.js';
import { questCardPng } from '../src/lib/playerCard.js';
test('daily list: 4 real tasks, proof as small note only', () => {
  // Bank tasks never name another item's action/channel.
  for (const g of GOALS) for (const r of ['E','D','C','B','A','S','SS'])
    for (const t of QUEST_DB[g][r])
      assert.doesNotMatch(t, /#help|#progress|#quest|help|mentor|teach/i, t);
  const q = questFor('u1', '2026-12-30', { xp: 0, game: { goal: 'study' } });
  assert.equal(q.items[0].kind, 'body');
  assert.ok(q.items[0].minutes >= 20);
  assert.equal(q.items[1].kind, 'study');
  assert.ok(q.totalMinutes <= 100, 'E load budget');
  assert.equal(q.items[2].kind, 'server');
  assert.ok(SERVER_ITEMS.some(s => s.text === q.items[2].text));
  // 4th point is a real bank task from another area, scaled by
  // rank, proof-photo tracked like the other bank tasks.
  assert.ok(EXTRA_GOALS.includes(q.items[3].kind), q.items[3].kind);
  assert.equal(q.items[3].proof, 'progress-photo');
  assert.equal(new Set(q.items.map(i => i.kind)).size, 4);
  assert.equal(new Set(q.items.map(i => i.text)).size, 4);
  assert.equal(new Set(q.items.map(i => i.taskId).filter(Boolean)).size, 3);
  // Proof is not a list task: lines are the 4 tasks only.
  assert.equal(q.lines.length, 4);
  assert.deepEqual(q.lines, q.items.map(i => i.text));
  assert.ok(q.lines.every(l => !/proof photo/i.test(l)));
  assert.equal(q.proofNote,
    'Note: post a proof photo in ﹒progress for each task — no proof, no XP');
  assert.equal(QUEST_PROOF_NOTE, q.proofNote);
  // Only body/fitness/habits/discipline picked: a second task
  // from the picked area, never a forced study/discipline task.
  for (const [goal, kinds] of [
      ['body', ['body', 'habits', 'server', 'body']],
      ['chess', ['body', 'chess', 'server', 'habits']],
      ['habits', ['body', 'habits', 'server', 'habits']],
      ['discipline', ['body', 'discipline', 'server', 'discipline']],
      ['mindfulness', ['body', 'mindfulness', 'server', 'habits']],
      ['fitness', ['fitness', 'habits', 'server', 'fitness']]]) {
    const qq = questFor('u1', '2026-12-30', { xp: 0, game: { goal } });
    // Filler area rotates habits/discipline for mixed lists.
    assert.equal(qq.items[0].kind, kinds[0], goal);
    assert.equal(qq.items[2].kind, 'server', goal);
    if (['body', 'fitness'].includes(goal))
      assert.ok(EXTRA_GOALS.includes(qq.items[1].kind), goal);
    else assert.equal(qq.items[1].kind, kinds[1], goal);
    if (['body', 'habits', 'discipline', 'fitness'].includes(goal))
      assert.equal(qq.items[3].kind, kinds[3], goal);
    else assert.ok(EXTRA_GOALS.includes(qq.items[3].kind), goal);
    assert.equal(new Set(qq.items.map(i => i.text)).size, 4, goal);
  }
  // Server item rotates: help, guild and reply all appear, and
  // every day has exactly one.
  const seen = new Set(), extraSeen = new Set();
  for (let d = 0; d < 30; d++) {
    const date = new Date(Date.UTC(2027, 0, 1 + d)).toISOString().slice(0, 10);
    const day = questFor('u1', date, { xp: 0, game: { goal: 'study' } });
    assert.equal(day.items.filter(i => i.kind === 'server').length, 1);
    assert.equal(day.items.length, 4);
    assert.equal(new Set(day.items.map(i => i.kind)).size, 4);
    seen.add(day.items[2].proof);
    extraSeen.add(day.items[3].kind);
  }
  assert.deepEqual([...seen].sort(), ['guild', 'help-reply', 'progress-reply']);
  assert.ok(extraSeen.size >= 2, [...extraSeen].join(',')); // 4th area rotates
  // Multi-goal set: bank slots rotate through every picked goal;
  // a pending set changes nothing until its date arrives.
  const multi = { xp: 0, game: { goals: ['study', 'chess', 'coding'],
    goal: 'study' } };
  const kindsSeen = new Set();
  for (let d = 0; d < 14; d++) {
    const date = new Date(Date.UTC(2027, 0, 1 + d)).toISOString().slice(0, 10);
    const day = questFor('u1', date, multi);
    assert.equal(day.items.length, 5); // 3 goals = 5 tasks
    assert.equal(new Set(day.items.map(i => i.kind)).size, 5);
    day.items.forEach(i => kindsSeen.add(i.kind));
  }
  for (const g of ['study', 'chess', 'coding'])
    assert.ok(kindsSeen.has(g), `${g} gets its turn`);
  const pending = { xp: 0, game: { goals: ['study'], goal: 'study',
    nextGoals: ['chess', 'coding'], nextGoalsFrom: '2027-01-02' } };
  assert.deepEqual(questFor('u1', '2027-01-01', pending).goals, ['study'],
    'today keeps the active set');
  assert.deepEqual(questFor('u1', '2027-01-02', pending).goals,
    ['chess', 'coding'], 'tomorrow uses the picked set');
  // Old-format stored quests convert: done items stay done, a
  // fully done old day pays nothing again.
  const old = { xp: 0, game: { goal: 'body', coins: 0, questsDone: 0, quests: [
    { date: '2026-12-30', slot: 0, done: true, type: 'photo' },
    { date: '2026-12-30', slot: 1, done: true, type: 'help' },
    { date: '2026-12-30', slot: 2, done: true, type: 'reply' },
    { date: '2026-12-30', slot: 3, done: true, type: 'focus' }] } };
  const converted = ensureQuests(old, 'u1', '2026-12-30')[0];
  assert.equal(converted.done, true);
  assert.equal(completeQuest(old, '2026-12-30').ok, false);
  assert.equal(old.xp, 0);
  // A stored 3-item list (proof as list line) with nothing done
  // upgrades to 4 tasks; a part-done one keeps its items.
  const stale = { xp: 0, game: { goal: 'study', coins: 0, quests: [
    { date: '2026-12-30', slot: 0, done: false, items: [
      { kind: 'body', proof: 'progress-photo', text: 'x', done: false },
      { kind: 'study', proof: 'progress-photo', text: 'y', done: false },
      { kind: 'server', proof: 'guild', text: 'z', done: false }],
      lines: ['x', 'y', 'z',
        'Post a proof photo in ﹒progress for each task above'] }] } };
  const upgraded = ensureQuests(stale, 'u1', '2026-12-30')[0];
  assert.equal(upgraded.items.length, 4);
  assert.ok(upgraded.lines.every(l => !/proof photo/i.test(l)));
  const partDone = { xp: 0, game: { goal: 'study', coins: 0, quests: [
    { date: '2026-12-30', slot: 0, done: false, items: [
      { kind: 'body', proof: 'progress-photo', text: 'x', done: true },
      { kind: 'study', proof: 'progress-photo', text: 'y', done: false },
      { kind: 'server', proof: 'guild', text: 'z', done: false }] }] } };
  assert.equal(ensureQuests(partDone, 'u1', '2026-12-30')[0].items.length, 3);
  const png = questCardPng({ username: 'mykrwt', rank: 'E',
    lines: q.lines, proofNote: q.proofNote, xp: 50, coins: 20 });
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
});

// 2026-12-30 (da): proper quest task bank — goal x rank, 8 tasks
// per cell, load scales E ~1h study to SS ~6h, rotation with gaps
// so the same task never repeats day after day at the same rank.
import { QUEST_BANK } from '../src/lib/game.js';
import { pickBankTask } from '../src/lib/questBank.js';
test('quest bank coverage, scaling, rotation without repeats', () => {
  const ranks = ['E', 'D', 'C', 'B', 'A', 'S', 'SS'];
  let total = 0;
  for (const g of GOALS) for (const r of ranks) {
    const pool = QUEST_BANK[g][r];
    assert.equal(pool.length, 8, `${g}/${r}`);
    assert.equal(new Set(pool.map(t => t.id)).size, 8);
    assert.equal(new Set(pool.map(t => t.text)).size, 8);
    total += pool.length;
  }
  assert.equal(total, 16 * 7 * 8);
  // Difficulty scales with rank for every goal; study 1h -> 6h,
  // body 30min light -> 2h split hard training.
  for (const g of GOALS) {
    const mins = ranks.map(r => QUEST_BANK[g][r][0].minutes);
    assert.deepEqual(mins, [...mins].sort((a, b) => a - b), g);
    assert.ok(mins.at(-1) > mins[0], g);
  }
  assert.equal(QUEST_BANK.study.E[0].minutes, 60);
  assert.equal(QUEST_BANK.study.SS[0].minutes, 360);
  assert.match(QUEST_BANK.study.E[0].text, /1 hour/);
  assert.match(QUEST_BANK.study.SS[0].text, /6 hours/);
  assert.equal(QUEST_BANK.body.E[0].minutes, 30);
  assert.equal(QUEST_BANK.body.SS[0].minutes, 120);
  // Rotation: 30 days at E rank study, the study and body tasks
  // never repeat within any 8 days in a row; a task returns only
  // once its pool is exhausted, least-recent first.
  const rec = { xp: 0, game: { goal: 'study', coins: 0, questsDone: 0 } };
  const ids = [], bodyIds = [];
  for (let d = 0; d < 30; d++) {
    const date = new Date(Date.UTC(2027, 0, 1 + d)).toISOString().slice(0, 10);
    const q = ensureQuests(rec, 'u1', date)[0];
    ids.push(q.items[1].taskId); bodyIds.push(q.items[0].taskId);
    // Same day again: identical list, history not re-recorded.
    const hist = [...rec.game.recentTasks];
    assert.deepEqual(ensureQuests(rec, 'u1', date)[0].items.map(i => i.taskId),
      q.items.map(i => i.taskId));
    assert.deepEqual(rec.game.recentTasks, hist);
  }
  for (let i = 0; i + 8 <= bodyIds.length; i++)
    assert.equal(new Set(bodyIds.slice(i, i + 8)).size, 8,
      `body repeat inside rotation window at ${i}`);
  assert.equal(new Set(ids.slice(0, 8)).size, 8); // full pool first
  for (let i = 0; i + 8 <= ids.length; i++)
    assert.equal(new Set(ids.slice(i, i + 8)).size, 8,
      `repeat inside rotation window at ${i}: ${ids.slice(i, i + 8)}`);
  assert.equal(ids[8], ids[0]); // exhausted -> least recent returns
  assert.ok(rec.game.recentTasks.length <= 32);
  // Rank-up does not hand back yesterday's action at bigger hours.
  const recent = ['study:E:3'];
  assert.notEqual(pickBankTask(QUEST_BANK.study.D, recent, 3).index, 3);
  // Goal switch regeneration cannot bring the replaced task back.
  const sw = { xp: 0, game: { goal: 'body', coins: 0, questsDone: 0 } };
  const first = ensureQuests(sw, 'u2', '2027-02-01')[0];
  const again = ensureQuests(sw, 'u2', '2027-02-01',
    { regenerate: true })[0];
  assert.notEqual(again.items[0].taskId, first.items[0].taskId);
  assert.notEqual(again.items[1].taskId, first.items[1].taskId);
});

import stickyModule from '../src/modules/sticky.js';
import { questOptionsCardPng } from '../src/lib/playerCard.js';
import { GOAL_BUTTONS } from '../src/lib/game.js';
test('quest options buttons: multi-toggle stays open, tomorrow-only, owner lock, no farm; sticky photo only', async () => {
  assert.equal(questOptionsCardPng({ username: 'mykrwt',
    selected: ['study', 'chess', 'coding'],
    goals: GOAL_BUTTONS }).subarray(1, 4).toString(), 'PNG');
  const game = (await import('../src/modules/game.js')).default;
  const today = (await import('../src/lib/social.js')).istDateString();
  const rec = { xp: 0, game: { goal: 'study', coins: 0, questsDone: 0,
    quests: [], recentTasks: [], guild: null, card: {}, lastCoinAt: {} } };
  const ctx = { user: () => rec, save: () => {}, buttons: (...r) => r,
    embed: (t, d, o = {}) => ({ title: t, description: d, ...o }),
    getDb: () => ({ users: {} }) };
  const click = async (customId, uid = 'u1') => {
    let out = null;
    const ok = await game.onButton({ customId,
      user: { id: uid, username: 'da' }, member: null,
      deferUpdate: async () => {}, reply: async (p) => { out = p; },
      editReply: async (p) => { out = p; } }, ctx);
    return { ok, out };
  };
  // Today's list exists; tapping goals only edits the set saved
  // for tomorrow — the card stays open and today never rerolls.
  ensureQuests(rec, 'u1', today);
  const first = rec.game.quests[0].items.map(i => i.text);
  let r = await click('quest:goal:study:u1'); // last goal: kept
  assert.equal(r.out.files[0].name, 'quest-options.png', 'stays open');
  assert.deepEqual(rec.game.goals, ['study']);
  assert.equal(rec.game.nextGoals ?? null, null);
  const stranger = await click('quest:goal:body:u1', 'u2');
  assert.equal(rec.game.goal, 'study', 'owner lock holds');
  assert.match(JSON.stringify(stranger.out), /belongs to/);
  // One task done, then add goals one by one: today stays,
  // picks wait for tomorrow, reward still pays once.
  completeQuest(rec, today, 'progress-photo');
  r = await click('quest:goal:body:u1');
  assert.equal(r.out.files[0].name, 'quest-options.png', 'stays open');
  r = await click('quest:goal:chess:u1');
  assert.equal(r.out.files[0].name, 'quest-options.png', 'still open');
  assert.deepEqual(rec.game.goals, ['study'], 'active set is today\'s');
  assert.deepEqual(rec.game.nextGoals, ['body', 'study', 'chess']);
  assert.ok(rec.game.nextGoalsFrom > today, 'applies from tomorrow');
  assert.deepEqual(rec.game.quests[0].items.map(i => i.text), first,
    'part-done list survives goal picks');
  // Tomorrow's quest is made from the picked set and promotes it.
  const tomorrow = new Date(`${today}T00:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const tmr = ensureQuests(rec, 'u1',
    tomorrow.toISOString().slice(0, 10))[0];
  assert.deepEqual(rec.game.goals, ['body', 'study', 'chess']);
  assert.equal(rec.game.nextGoals, null);
  assert.equal(tmr.items.length, 5); // 3 goals = 5 tasks
  assert.ok(['study', 'chess'].every(k =>
    tmr.items.some(i => i.kind === k)),
    'tomorrow uses the selected set');
  // Back to today for the reward check below.
  rec.game.quests = [{ date: today, slot: 0, done: false, xp: 50,
    coins: 20, items: first.map((text, i) => ({ text,
      proof: i === 2 ? 'guild' : 'progress-photo', done: i === 0 })) }];
  completeQuest(rec, today, 'progress-photo');
  completeQuest(rec, today, 'progress-photo');
  const last = completeQuest(rec, today);
  assert.equal(last.complete, true); assert.equal(last.xp, 50);
  assert.equal(completeQuest(rec, today).ok, false, 'no second reward');
  // Progress sticky: photo embed ONLY, no text embed (da). The
  // fake-proof punishment lives on the card image itself.
  stickyModule.ctx = { config: {}, SEP: '---',
    embed: (t, d, o = {}) => ({ data: { title: t }, title: t,
      description: d, ...o }),
    channelId: (g, k) => k === 'progress' ? 'p1' : '' };
  const payload = stickyModule.payloadFor({ id: 'p1', guild: {} });
  assert.equal(payload.embeds.length, 1, 'single photo embed');
  assert.equal(payload.embeds[0].image, 'attachment://progress-sticky.webp');
  assert.equal(payload.embeds[0].title, '');
  assert.equal(payload.embeds[0].description, '');
  assert.equal(payload.files.length, 1);
  assert.equal(payload.files[0].name, 'progress-sticky.webp');
  assert.ok(payload.files[0].attachment.length > 1000);
  // Bump sticky: photo embed ONLY too (da) — no duplicate text
  // above the card; Top.gg vote is one link button under it.
  stickyModule.ctx = { config: {}, SEP: '---',
    embed: (t, d, o = {}) => ({ data: { title: t }, title: t,
      description: d, ...o }),
    buttons: (...r) => r,
    channelId: (g, k) => k === 'bump' ? 'b1' : '' };
  const bump = stickyModule.payloadFor({ id: 'b1', guild: {} });
  assert.equal(bump.embeds.length, 1, 'single photo embed');
  assert.equal(bump.embeds[0].image, 'attachment://bump-sticky.webp');
  assert.equal(bump.embeds[0].title, '');
  assert.equal(bump.embeds[0].description, '');
  assert.equal(bump.embeds[0].author, false);
  assert.equal(bump.files.length, 1);
  assert.equal(bump.files[0].name, 'bump-sticky.webp');
  assert.ok(bump.files[0].attachment.length > 1000);
  assert.deepEqual(bump.components,
    [[{ kind: 'link', label: 'Vote on Top.gg',
      url: 'https://top.gg/discord/servers/924368700910927872' }]]);
});

// Purple-frame conversion (da, 2026-12-30): old text-only command
// outputs keep their embed text and gain the card image.
import { infoCardPng, streakFrameCardPng, cardTextLines }
  from '../src/lib/playerCard.js';
import { cardPayload } from '../src/lib/cardReply.js';
test('info card + card payload + purple streak card render', () => {
  assert.equal(infoCardPng({ title: 'supporter progress',
    lines: ['Help 12 / 50', 'Resources 1 / 3'] })
    .subarray(1, 4).toString(), 'PNG');
  assert.equal(streakFrameCardPng({ username: 'da', count: 7, best: 12 })
    .subarray(1, 4).toString(), 'PNG');
  assert.equal(streakFrameCardPng({ username: 'da', count: 0 })
    .subarray(1, 4).toString(), 'PNG');
  assert.deepEqual(cardTextLines('━'.repeat(12) +
    '\n\n» **Day 3** in #progress\n\n[link](https://x.example)'),
    ['Day 3 in #progress', 'link']);
  const ctx = { embed: (t, d, o = {}) => ({ title: t, description: d, ...o }) };
  const p = cardPayload(ctx, { flags: 64, title: 'pong',
    desc: '» Latency: **42ms**' });
  assert.equal(p.flags, 64);
  assert.equal(p.embeds[0].description, '» Latency: **42ms**',
    'embed text kept');
  assert.equal(p.embeds[0].image, undefined, 'no photo under embed');
  assert.equal(p.files, undefined, 'embed only (da format audit)');
});

// da full flow (2026-12-30): welcome/profile-edit/shop purple
// cards, perks render + free edit after buying, owner locks.
import { ownedPerks, setPerkValue } from '../src/lib/game.js';
import { profileEditCardPng, coinsCardPng, shopFrameCardPng } from '../src/lib/playerCard.js';
import { photoUrlOk } from '../src/lib/profile.js';
import profileModule from '../src/modules/profile.js';
test('shop perks owned once, edit free, profile edit states, purple cards', async () => {
  const rec = { xp: 0, game: { coins: 1000, card: {} } };
  assert.equal(buyPerk(rec, 'ring', '#f472b6').ok, true);
  assert.equal(rec.game.coins, 750);
  assert.equal(rec.game.card.ring, 0xf472b6);
  const again = buyPerk(rec, 'ring', '#22c55e'); // owned: free edit
  assert.equal(again.alreadyOwned, true);
  assert.equal(rec.game.coins, 750, 'no second charge');
  assert.equal(setPerkValue(rec, 'bio', 'hi').reason, 'not-owned');
  buyPerk(rec, 'bio', 'boards 2027');
  assert.equal(setPerkValue(rec, 'bio', 'new bio').ok, true);
  assert.equal(rec.game.card.bio, 'new bio');
  assert.deepEqual(ownedPerks(rec).map(p => p.id), ['bio', 'ring']);
  assert.equal(photoUrlOk('https://example.com/a.png'), true);
  assert.equal(photoUrlOk('https://127.0.0.1/a.png'), false);
  assert.equal(photoUrlOk('http://example.com/a.png'), false);
  for (const png of [
    welcomeCardPng({ username: 'mykrwt' }),
    profileEditCardPng({ username: 'mykrwt', owned: [], coins: 40 }),
    profileEditCardPng({ username: 'mykrwt', coins: 340,
      owned: [{ name: 'Card bio' }, { name: 'Card ring' }] }),
    coinsCardPng({ username: 'mykrwt', coins: 340 }),
    shopFrameCardPng({ coins: 340, owned: ['bio'],
      items: [{ id: 'bio', icon: '✎', name: 'Card bio', price: 100,
        use: 'One line about you' }] }),
    hunterCardPng({ username: 'mykrwt', level: 5, rank: 'D', coins: 340,
      bio: 'boards 2027', title: 'Night Owl', colour: 0xa855f7,
      ring: 0xf472b6 }),
  ]) assert.equal(png.subarray(1, 4).toString(), 'PNG');

  // /profile edit: nothing bought vs bought, owner-locked modal.
  const db = { users: { u1: { xp: 0, game: { coins: 40, card: {} } } },
    guilds: {} };
  const ctx = { getDb: () => db, save: () => {},
    user: (id) => (db.users[id] ??= { xp: 0 }),
    config: { supporterHelpTarget: 50, supporterLearnTarget: 3 },
    embed: (t, d, o = {}) => ({ title: t, description: d, ...o }),
    buttons: (...r) => r, roleOf: () => null, SEP: '---' };
  const editIx = (uid = 'u1') => ({ commandName: 'profile',
    user: { id: uid, username: 'da' },
    guild: { members: { cache: new Map(), fetch: async () => null } },
    options: { getSubcommand: () => 'edit' },
    reply: async (p) => { editIx.out = p; } });
  await profileModule.onCommand(editIx(), ctx);
  assert.equal(editIx.out.flags, 64);
  assert.equal(editIx.out.embeds[0].image,
    'attachment://profile-edit.png', 'edit card photo embed only');
  assert.equal(editIx.out.embeds[0].description, '');
  // Nothing bought (da, 2026-12-30): edit card + shop button
  // ONLY — no hunter/profile preview image.
  assert.deepEqual(editIx.out.files.map(f => f.name),
    ['profile-edit.png']);
  assert.equal(editIx.out.components.flat()[0].customId, 'profile:shop:u1');
  db.users.u1.game.card = { bio: 'old bio', ring: 0xf472b6 };
  await profileModule.onCommand(editIx(), ctx);
  // Bought state (da design): profile card on top ONLY — no
  // embed/text above it — Edit buttons below it.
  assert.equal(editIx.out.content, '');
  assert.deepEqual(editIx.out.embeds, []);
  assert.deepEqual(editIx.out.files.map(f => f.name), ['hunter-card.png']);
  assert.deepEqual(editIx.out.components.flat().map(b => b.customId),
    ['profile:edit:bio:u1', 'profile:edit:ring:u1']);
  assert.deepEqual(editIx.out.components.flat().map(b => b.label),
    ['Edit bio', 'Edit ring']);
  const cardBefore = editIx.out.files[0].attachment;
  // Stranger cannot open the edit modal.
  let stranger = null;
  await profileModule.onButton({ customId: 'profile:edit:bio:u1',
    user: { id: 'u2', username: 'x' },
    reply: async (p) => { stranger = p; },
    showModal: async () => { stranger = 'modal'; } }, ctx);
  assert.match(stranger.embeds[0].description, /someone else/);
  // Owner modal submit: free bio change, SAME message updated —
  // top card re-rendered with the new value, buttons still below.
  let modalOut = null, modalReply = null;
  await profileModule.onModal({ customId: 'profile:edit:bio:u1',
    user: { id: 'u1', username: 'da' },
    guild: { members: { cache: new Map(), fetch: async () => null } },
    fields: { getTextInputValue: () => 'fresh bio' },
    isFromMessage: () => true,
    update: async (p) => { modalOut = p; },
    reply: async (p) => { modalReply = p; } }, ctx);
  assert.equal(db.users.u1.game.card.bio, 'fresh bio');
  assert.equal(db.users.u1.game.coins, 40, 'edit charged nothing');
  assert.equal(modalReply, null, 'no new message on save');
  assert.deepEqual(modalOut.embeds, []);
  assert.deepEqual(modalOut.attachments, [],
    'old card image dropped, new one replaces it');
  assert.deepEqual(modalOut.files.map(f => f.name), ['hunter-card.png']);
  assert.notDeepEqual(modalOut.files[0].attachment, cardBefore,
    'top card re-rendered with the new bio');
  assert.deepEqual(modalOut.components.flat().map(b => b.customId),
    ['profile:edit:bio:u1', 'profile:edit:ring:u1']);
  // Saved value is what the next /profile show renders (anyone).
  let showOut = null;
  await profileModule.onCommand({ commandName: 'profile',
    user: { id: 'u2', username: 'x' },
    guild: { members: { cache: new Map(), fetch: async () => null } },
    options: { getSubcommand: () => 'show',
      getUser: () => ({ id: 'u1', username: 'da' }) },
    reply: async (p) => { showOut = p; } }, ctx);
  assert.deepEqual(showOut.files.map(f => f.name), ['hunter-card.png']);
  assert.deepEqual(showOut.files[0].attachment,
    modalOut.files[0].attachment, 'show renders the saved card');
});

import { readFileSync } from 'node:fs';
import { isOldQuestGuideMessage, cleanupOldQuestGuides }
  from '../src/modules/game.js';
test('no morning guide embed; boot cleanup deletes only old guide embeds', async () => {
  const src = readFileSync(new URL('../src/modules/game.js', import.meta.url), 'utf8');
  // Morning tick posts quest cards only — no guide embed send left.
  assert.doesNotMatch(src, /const GUIDE|ctx\.embed\('daily quest|daily-quest\.png/);
  assert.match(src, /questPayload\(user, q, \{ ping: true,/);
  const guide = { id: '1', author: { id: 'bot' },
    embeds: [{ title: 'daily quest',
      description: '**How Desire works**\n1. ...' }] };
  const card = { id: '2', author: { id: 'bot' }, content: '<@u1>',
    embeds: [] }; // quest card: mention + image, never matches
  const member = { id: '3', author: { id: 'u1' },
    embeds: [{ description: '**How Desire works**' }] };
  assert.equal(isOldQuestGuideMessage(guide, 'bot'), true);
  assert.equal(isOldQuestGuideMessage(card, 'bot'), false);
  assert.equal(isOldQuestGuideMessage(member, 'bot'), false);
  const deleted = [];
  const msgs = [guide, card, member].map(m =>
    ({ ...m, delete: async () => { deleted.push(m.id); } }));
  const ctx = { client: { user: { id: 'bot' } },
    channelOf: () => ({ isTextBased: () => true,
      messages: { fetch: async () => new Map(msgs.map(m => [m.id, m])) } }) };
  assert.equal(await cleanupOldQuestGuides({}, ctx), 1);
  assert.deepEqual(deleted, ['1']);
});
