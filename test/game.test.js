import test from 'node:test';
import assert from 'node:assert/strict';
import { rankForXp, questFor, completeQuest, applyPenalty,
  revokeQuestItem, goalsForRoleName, goalsFromRoleNames,
  lockGoals, lockedGoals, activeGoals, cleanGoals,
  questTaskCount, questReward,
  helpProofOk, replyProofOk } from '../src/lib/game.js';
import { normalizeName, STRUCTURE } from '../src/lib/structure.js';

test('ranks climb slowly, direct from XP (no levels)', () => {
  assert.equal(rankForXp(0), 'E'); assert.equal(rankForXp(1150), 'D');
  assert.equal(rankForXp(7030), 'C'); assert.equal(rankForXp(386080), 'S');
  assert.equal(rankForXp(1192550), 'SS');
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
test('onboarding role names map to goals by keyword', () => {
  assert.deepEqual(goalsForRoleName('Study'), ['study']);
  assert.deepEqual(goalsForRoleName('📚 Studying'), ['study']);
  assert.deepEqual(goalsForRoleName('Board Exam'), ['study']);
  assert.deepEqual(goalsForRoleName('Gym / Fitness'), ['workout']);
  assert.deepEqual(goalsForRoleName('Workout'), ['workout']);
  assert.deepEqual(goalsForRoleName('Web Dev'), ['coding']);
  assert.deepEqual(goalsForRoleName('Mental Health'), ['habits']);
  assert.deepEqual(goalsForRoleName('Chess Club'), ['study']);
  assert.deepEqual(goalsForRoleName('Self-Discipline'), ['habits']);
  // One role may carry two goals.
  assert.deepEqual(goalsForRoleName('Study & Coding'),
    ['study', 'coding']);
  // The exact 8 onboarding goal names map to themselves.
  for (const g of ['study', 'workout', 'business', 'coding',
      'reading', 'habits', 'language', 'art'])
    assert.deepEqual(goalsForRoleName(g), [g], g);
  // "Language learning" is language, not study too; saying study
  // outright keeps both.
  assert.deepEqual(goalsForRoleName('Language Learning'), ['language']);
  assert.deepEqual(goalsForRoleName('Language + Study'),
    ['study', 'language']);
  // Whole-word matching: no match inside other words, and
  // non-goal roles map to nothing.
  assert.deepEqual(goalsForRoleName('Smart'), []);
  assert.deepEqual(goalsForRoleName('already'), []);
  assert.deepEqual(goalsForRoleName('rank E'), []);
  assert.deepEqual(goalsForRoleName('member'), []);
  assert.deepEqual(goalsForRoleName(''), []);
  assert.deepEqual(goalsFromRoleNames(['Study', 'Gym', 'Study', 'member']),
    ['study', 'workout']);
});

test('quest is XP only: scaling, no coin fields, revoke takes XP back', () => {
  // 1-2 goals = 4 tasks, then +1 per goal up to 8; reward is
  // +50 XP at 4 tasks, +10 XP per extra task, nothing else.
  assert.deepEqual([1, 2, 3, 4, 5, 6, 16].map(questTaskCount),
    [4, 4, 5, 6, 7, 8, 8]);
  assert.deepEqual([4, 5, 8].map(questReward),
    [{ xp: 50 }, { xp: 60 }, { xp: 90 }]);
  const rec = { xp: 100, game: { lockedGoals: ['study', 'coding'],
    coins: 7 } }; // legacy coin balance: never paid into any more
  const q = questFor('u1', '2026-12-30', rec);
  assert.equal(q.items.length, 4); assert.equal(q.xp, 50);
  assert.equal('coins' in q, false);
  assert.ok(q.items.every(i => !('coins' in i) && !('paidCoins' in i)));
  rec.game.quests = [q];
  let last;
  for (let i = 0; i < 4; i++) {
    last = completeQuest(rec, '2026-12-30');
    assert.equal('coins' in last, false);
    assert.equal('totalCoins' in last, false);
  }
  assert.equal(last.complete, true); assert.equal(last.totalXp, 50);
  assert.equal(rec.xp, 150); assert.equal(rec.game.coins, 7,
    'legacy coins untouched');
  // Proof deleted: that task un-ticks and its paid share (plus
  // the completion bonus on the finishing task) comes back off.
  const paid = last.item.paidXp;
  const r = revokeQuestItem(rec, q, last.item);
  assert.equal(r.ok, true); assert.equal(r.xp, paid);
  assert.equal(rec.xp, 150 - paid);
  assert.equal(last.item.done, false); assert.equal(q.done, false);
  assert.equal(rec.game.questsDone, 0);
  assert.equal(revokeQuestItem(rec, q, last.item).ok, false,
    'cannot revoke twice');
  // Floor at zero: revoking never makes XP negative.
  rec.xp = 3;
  const doneItem = q.items.find(i => i.done);
  revokeQuestItem(rec, q, doneItem);
  assert.equal(rec.xp, 0);
});

test('goals are locked: lock mirrors, locked set wins, drafts ignored', () => {
  const rec = { xp: 0, game: {} };
  assert.deepEqual(lockGoals(rec, ['coding', 'study', 'nope', 'coding']),
    ['study', 'coding'], 'cleaned to known goals, canonical order');
  assert.deepEqual(lockedGoals(rec), ['study', 'coding']);
  assert.deepEqual(rec.game.goals, ['study', 'coding'], 'mirror synced');
  assert.equal(rec.game.goal, 'study', 'legacy mirror synced');
  assert.equal(lockGoals(rec, ['nope']), null, 'empty set never locks');
  assert.deepEqual(lockedGoals(rec), ['study', 'coding'], 'lock unchanged');
  // Locked set beats every older/draft field a member could set.
  rec.game.draftGoals = ['coding'];
  rec.game.nextGoals = ['business', 'art'];
  rec.game.goals = ['coding'];
  assert.deepEqual(activeGoals(rec), ['study', 'coding']);
  assert.deepEqual(questFor('u1', '2026-12-30', rec).goals,
    ['study', 'coding']);
  // Pre-lock records still resolve: goals mirror, then single goal.
  assert.deepEqual(activeGoals({ game: { goals: ['music'] } }), ['art'],
    'legacy music migrates to art');
  assert.deepEqual(activeGoals({ game: { goal: 'art' } }), ['art']);
  assert.deepEqual(activeGoals({ game: {} }), []);
  assert.deepEqual(cleanGoals('study'), []);
  assert.deepEqual(cleanGoals(null), []);
});

test('16-goal records migrate to 8, today quest sane', () => {
  // Locked legacy goals merge/dedupe; XP and history untouched.
  const rec = { xp: 500, game: { lockedGoals: ['body', 'fitness',
    'exam', 'money'], goals: ['body'], goal: 'fitness',
    questsDone: 9, recentTasks: ['body:E:1', 'fitness:E:1',
      'exam:E:2'] } };
  const q = ensureQuests(rec, 'u1', '2026-12-31')[0];
  assert.deepEqual(rec.game.lockedGoals,
    ['study', 'workout', 'business']);
  assert.deepEqual(q.goals, ['study', 'workout', 'business']);
  assert.equal(rec.xp, 500); assert.equal(rec.game.questsDone, 9);
  assert.ok(rec.game.recentTasks.includes('workout:E:1'));
  assert.ok(rec.game.recentTasks.includes('study:E:2'));
  // Untouched quest issued under old goals rebuilds today.
  const stale = { xp: 0, game: { lockedGoals: ['chess'], quests: [{
    date: '2026-12-31', xp: 50, goals: ['chess'], items: [
      { kind: 'body', proof: 'progress-photo', text: 'x', done: false },
      { kind: 'chess', proof: 'progress-photo', text: 'y', done: false },
      { kind: 'server', proof: 'focus-25', text: 'z', done: false },
      { kind: 'discipline', proof: 'progress-photo', text: 'w',
        done: false }] }] } };
  const rebuilt = ensureQuests(stale, 'u2', '2026-12-31')[0];
  assert.deepEqual(rebuilt.goals, ['study']);
  assert.ok(rebuilt.items.every(i =>
    ['study', 'workout', 'habits', 'server'].includes(i.kind)));
  // Started quest keeps its items; only labels migrate.
  const started = { xp: 0, game: { lockedGoals: ['music'], quests: [{
    date: '2026-12-31', xp: 50, goals: ['music'], items: [
      { kind: 'body', proof: 'progress-photo', text: 'x', done: true,
        paidXp: 8 },
      { kind: 'music', proof: 'progress-photo', text: 'y', done: false },
      { kind: 'server', proof: 'focus-25', text: 'z', done: false },
      { kind: 'mindfulness', proof: 'progress-photo', text: 'w',
        done: false }] }] } };
  const kept = ensureQuests(started, 'u3', '2026-12-31')[0];
  assert.deepEqual(kept.items.map(i => i.text), ['x', 'y', 'z', 'w']);
  assert.deepEqual(kept.items.map(i => i.kind),
    ['workout', 'art', 'server', 'habits']);
  assert.deepEqual(kept.goals, ['art']);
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
  assert.ok(names.includes('quest'));
  assert.ok(!names.includes('guild') && !names.includes('guilds'),
    'guild channel left the structure with guilds');
  assert.equal(new Set(names).size, names.length);
});
import { nicknameWithRank } from '../src/lib/game.js';
test('nickname bracket rank clear', () => {
  assert.equal(nicknameWithRank('mykrwt', 'E'), 'mykrwt [E Rank]');
  assert.equal(nicknameWithRank('mykrwt [E Rank]', 'S'), 'mykrwt [S Rank]');
});
import { GOALS, QUEST_DB } from '../src/lib/game.js';
import { welcomeCardPng, hunterCardPng } from '../src/lib/playerCard.js';
test('8 goals, quest db every goal x rank, cards render', () => {
  assert.deepEqual(GOALS, ['study', 'workout', 'business', 'coding',
    'reading', 'habits', 'language', 'art']);
  for (const g of GOALS) for (const r of ['E','D','C','B','A','S','SS'])
    assert.equal(QUEST_DB[g][r].length, 8);
  assert.equal(welcomeCardPng('mykrwt').subarray(1,4).toString(), 'PNG');
  assert.equal(hunterCardPng({username:'mykrwt',rank:'D',xp:1200,xpNext:7030}).subarray(1,4).toString(), 'PNG');
});

test('stale picker/shop/guild buttons answer, change nothing', async () => {
  const game = (await import('../src/modules/game.js')).default;
  const rec = { xp: 0, game: { lockedGoals: ['study'] } };
  const ctx = { user: () => rec, save: () => {},
    buttons: (...rows) => rows,
    embed: (t, d, o = {}) => ({ title: t, description: d, ...o }),
    getDb: () => ({ users: { u9: rec } }) };
  for (const customId of ['quest:goal:exam', 'quest:goal:exam:u9',
      'quest:start:u9', 'quest:today:u9', 'shop:buy:bio:u9',
      'guild:join:night-owls:u9', 'guildinvite:accept:x:u9']) {
    let out = null;
    const ix = { customId, user: { id: 'u9', username: 'mykrwt' },
      member: null, reply: async (pl) => { out = pl; } };
    assert.equal(await game.onButton(ix, ctx), true, customId);
    assert.equal(out.flags, 64, 'ephemeral');
    assert.match(out.embeds[0].description, /old card/, customId);
    assert.match(out.embeds[0].description, /\/quest/, customId);
  }
  assert.deepEqual(rec.game.lockedGoals, ['study'], 'lock untouched');
  assert.equal(rec.game.draftGoals, undefined, 'no picker state created');
  // Unknown buttons are not claimed by the game module.
  assert.equal(await game.onButton({ customId: 'ui:profile:u9',
    user: { id: 'u9' }, member: null,
    reply: async () => {} }, ctx), false);
});

import { leaderboardPayload, streakLeaderboardPayload } from '../src/lib/systemPages.js';
import { istDateString } from '../src/lib/social.js';
test('system pages: leaderboard panels, top 5, no buttons', async () => {
  const ctx = { embed: (t, d, o = {}) => ({ title: t, description: d, ...o }),
    buttons: (...r) => r,
    client: { users: { cache: new Map([['u1', { username: 'mykrwt' }]]),
      fetch: async (id) => ({ username: id }) } } };
  const db = { users: Object.fromEntries(Array.from({ length: 7 },
    (_, i) => [`u${i + 1}`, { xp: 100 - i }])) };
  const lb = await leaderboardPayload(ctx, db, 'u7');
  assert.deepEqual(lb.components, [], 'no pagination buttons (da)');
  assert.deepEqual(lb.files.map(f => f.name), ['leaderboard.png']);
  assert.equal(lb.embeds[0].image, 'attachment://leaderboard.png');
  assert.match(lb.embeds[0].footer, /Your position: #7 of 7/);
  assert.deepEqual(lb.attachments, [], 'old attachment cleared on edit');

  const today = istDateString();
  const sdb = { users: Object.fromEntries(Array.from({ length: 7 },
    (_, i) => [`u${i + 1}`, { progressStreak: {
      count: Math.max(1, 5 - i), best: Math.max(1, 5 - i),
      lastDate: today } }])) };
  const slb = await streakLeaderboardPayload(ctx, sdb, 'u7');
  assert.deepEqual(slb.components, [], 'streak board: no buttons');
  assert.deepEqual(slb.files.map(f => f.name), ['streak-leaderboard.png']);
  assert.equal(slb.embeds[0].image,
    'attachment://streak-leaderboard.png');
  assert.match(slb.embeds[0].footer, /Your position: #7 of 7/);
  const empty = await streakLeaderboardPayload(ctx, { users: {} }, 'u1');
  assert.match(empty.embeds[0].footer, /start Day 1/);
});

// Progress-photo-only message XP (chat no XP, quest rewards
// kept), ranks channel lookup, leaderboard panel.
import { isProgressXpPost, XP_DAILY_GAIN_CAP } from '../src/lib/xp.js';
import xpModule from '../src/modules/xp.js';
import { findRanksChannel } from '../src/modules/ranks.js';
test('progress-photo XP + ranks card + leaderboard panel', async () => {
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
  await xpModule.onMessage(msg('c1', []), ctx);
  assert.equal(rec.xp, 0); // chat: no XP
  await xpModule.onMessage(msg('c1', [photo]), ctx);
  assert.equal(rec.xp, 0); // chat photo: no XP
  await xpModule.onMessage(msg('p1', []), ctx);
  assert.equal(rec.xp, 0); // progress text-only: no XP
  await xpModule.onMessage(msg('p1', [photo], ''), ctx);
  assert.equal(rec.xp, 0); // first photo: streak only, no XP yet
  for (let i = 2; i <= 4 && !rec.xp; i++) {
    rec.lastXpAt = 0;
    await xpModule.onMessage(msg('p1',
      [{ name: `win${i}.png`, size: 50000 + i, contentType: 'image/png' }], ''), ctx);
  }
  assert.ok(rec.xp >= 15 && rec.xp <= 25); // hidden payout point reached
  const after = rec.xp;
  await xpModule.onMessage(msg('p1',
    [{ name: 'win2.png', size: 11, contentType: 'image/png' }], ''), ctx);
  assert.equal(rec.xp, after); // 60s cooldown

  // Leaderboard: one embed image, top 5, no buttons, old
  // attachment cleared on edit.
  const pageCtx = { embed: (t, d, o = {}) => ({ title: t, description: d, ...o }),
    buttons: (...r) => r,
    client: { users: { cache: new Map(), fetch: async (id) => ({ username: id }) } } };
  const db = { users: Object.fromEntries(Array.from({ length: 7 },
    (_, i) => [`u${i + 1}`, { xp: 100 - i }])) };
  const lbPage2 = await leaderboardPayload(pageCtx, db, 'u1');
  assert.deepEqual(lbPage2.attachments, []);
  assert.deepEqual(lbPage2.files.map(f => f.name), ['leaderboard.png']);
  assert.deepEqual(lbPage2.components, []);
  assert.match(lbPage2.embeds[0].footer, /Your position: #1 of 7/);

  // Ranks channel lookup (announcements only, no pinned card).
  const ranksCh = { id: 'r1', name: '﹒ranks', isTextBased: () => true };
  const guild = { channels: { cache: new Map(
    [['r1', ranksCh], ['c1', { id: 'c1', name: 'chat', isTextBased: () => true }]]) } };
  assert.equal(findRanksChannel(guild, { channelOf: () => null }), ranksCh);
  assert.equal(findRanksChannel({ channels: { cache: new Map() } },
    { channelOf: () => null }), null);
});

// ONE quest card a day with a mixed DO THIS list; +50 XP total
// (XP only), paid once when the whole list is done. Progress
// progress XP pays only once per IST day.
import { QUEST_DAILY_CAP, questsFor, ensureQuests } from '../src/lib/game.js';
import { applyProgressXp, progressXpCapped } from '../src/lib/xp.js';
test('one daily list, reward once when all done; progress XP once a day', () => {
  assert.equal(QUEST_DAILY_CAP, 1);
  const rec = { xp: 0, game: { lockedGoals: ['study'], coins: 7,
    questsDone: 0 } }; // legacy coins stay untouched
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
  assert.equal(r3.xp, 26); assert.equal('coins' in r3, false);
  assert.equal(r3.totalXp, 50); assert.equal('totalCoins' in r3, false);
  assert.equal(rec.xp, 50); assert.equal(rec.game.coins, 7,
    'XP only: legacy coin balance never grows');
  assert.equal(completeQuest(rec, '2026-12-30').reason, 'all-done');
  assert.equal(rec.xp, 50); // reward paid once only
  // Staff goal change cannot farm a second reward: done list kept.
  lockGoals(rec, ['coding']);
  assert.equal(ensureQuests(rec, 'u1', '2026-12-30',
    { regenerate: true })[0].done, true);
  // Penalty: only when no item of the day was done.
  const lazy = { xp: 100, game: { goal: 'habits',
    quests: [{ date: '2026-12-28', items: [{ text: 'x', proof: 'progress-photo', done: true }] }] } };
  ensureQuests(lazy, 'u2', '2026-12-29');
  assert.equal(applyPenalty(lazy, '2026-12-30').ok, true);
  assert.equal(lazy.xp, 80);
  const partial = { xp: 100, game: { goal: 'habits' } };
  ensureQuests(partial, 'u3', '2026-12-29');
  completeQuest(partial, '2026-12-29', 'progress-photo');
  assert.equal(applyPenalty(partial, '2026-12-30').ok, false);

  // Progress XP: pays once, at the hidden payout point.
  const p = { xp: 90 };
  const g0 = applyProgressXp(p, '2026-12-30', 25, { rand: () => 0 });
  assert.equal(g0.waiting, true); assert.equal(g0.xp, 0);
  assert.equal(p.xp, 90); // first photo pays nothing
  const g1 = applyProgressXp(p, '2026-12-30', 25);
  assert.equal(g1.ok, true); assert.equal(g1.xp, 25);
  assert.equal(p.xp, 115); // payout gain pays in full
  assert.equal(progressXpCapped(p, '2026-12-30'), true);
  const g2 = applyProgressXp(p, '2026-12-30', 25);
  assert.equal(g2.ok, false); assert.equal(p.xp, 115);
  // Quest XP still pays the same day.
  p.game = { goal: 'study', questsDone: 0 };
  ensureQuests(p, 'u4', '2026-12-30');
  completeQuest(p, '2026-12-30', 'progress-photo');
  completeQuest(p, '2026-12-30', 'progress-photo');
  completeQuest(p, '2026-12-30', 'progress-photo');
  const server = p.game.quests[0].items[2].proof;
  assert.equal(completeQuest(p, '2026-12-30', server).complete, true);
  assert.ok(p.xp > 115);
  // Next IST day: progress XP works again.
  assert.equal(progressXpCapped(p, '2026-12-31'), false);
  assert.equal(applyProgressXp(p, '2026-12-31', 20,
    { rand: () => 0 }).waiting, true);
  assert.equal(applyProgressXp(p, '2026-12-31', 20).xp, 20);
});

// 2026-12-30 (da): one card, mixed DO THIS list of 4 real
// tasks — workout item, goal/study bank item, one server-activity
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
  assert.equal(q.items[0].kind, 'workout');
  assert.ok(q.items[0].minutes >= 30);
  assert.equal(q.items[1].kind, 'study');
  assert.ok(q.totalMinutes <= 130, 'E load budget, around 2 hours');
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
    'How it works: do each task, then post one proof photo for ' +
    'each photo task in ﹒progress. If the photo matches the task, ' +
    'it ticks and you get XP. Help and focus tasks tick by ' +
    'themselves when you do them. Finish every task for the ' +
    'bonus — no proof, no XP');
  assert.equal(QUEST_PROOF_NOTE, q.proofNote);
  // Only workout/habits picked: a second task from the picked
  // area, never a forced other-area task.
  for (const [goal, kinds] of [
      ['workout', ['workout', 'habits', 'server', 'workout']],
      ['coding', ['workout', 'coding', 'server', 'habits']],
      ['habits', ['workout', 'habits', 'server', 'habits']]]) {
    const qq = questFor('u1', '2026-12-30', { xp: 0, game: { goal } });
    assert.equal(qq.items[0].kind, kinds[0], goal);
    assert.equal(qq.items[2].kind, 'server', goal);
    if (goal === 'workout')
      assert.ok(EXTRA_GOALS.includes(qq.items[1].kind), goal);
    else assert.equal(qq.items[1].kind, kinds[1], goal);
    if (['workout', 'habits'].includes(goal))
      assert.equal(qq.items[3].kind, kinds[3], goal);
    else assert.ok(EXTRA_GOALS.includes(qq.items[3].kind), goal);
    assert.equal(new Set(qq.items.map(i => i.text)).size, 4, goal);
  }
  // Server item rotates: help, focus and plan-photo all appear (the
  // guild item is gone), and every day has exactly one.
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
  assert.deepEqual([...seen].sort(),
    ['focus-25', 'help-reply', 'progress-photo']);
  assert.deepEqual([...extraSeen], ['habits']); // 4th area is habits
  // Multi-goal locked set: bank slots rotate through every
  // locked goal; draft/next-goal fields change nothing.
  const multi = { xp: 0, game: { lockedGoals: ['study', 'business', 'coding'],
    goal: 'study', nextGoals: ['art'], draftGoals: ['art'] } };
  const kindsSeen = new Set();
  for (let d = 0; d < 14; d++) {
    const date = new Date(Date.UTC(2027, 0, 1 + d)).toISOString().slice(0, 10);
    const day = questFor('u1', date, multi);
    assert.deepEqual(day.goals, ['study', 'business', 'coding']);
    assert.equal(day.items.length, 5); // 3 goals = 5 tasks
    assert.equal(day.xp, 60);
    assert.equal(new Set(day.items.map(i => i.kind)).size, 5);
    day.items.forEach(i => kindsSeen.add(i.kind));
  }
  for (const g of ['study', 'business', 'coding'])
    assert.ok(kindsSeen.has(g), `${g} gets its turn`);
  // Staff lock change: an untouched today list rebuilds from the
  // new goals; a started list is kept and new goals start tomorrow.
  const untouched = { xp: 0, game: { lockedGoals: ['study'] } };
  ensureQuests(untouched, 'u5', '2026-12-30');
  lockGoals(untouched, ['business', 'coding']);
  const rebuilt = ensureQuests(untouched, 'u5', '2026-12-30')[0];
  assert.deepEqual(rebuilt.goals, ['business', 'coding']);
  assert.ok(rebuilt.items.some(i => i.kind === 'business'));
  const startedRec = { xp: 0, game: { lockedGoals: ['study'] } };
  const startedQ = ensureQuests(startedRec, 'u6', '2026-12-30')[0];
  completeQuest(startedRec, '2026-12-30', 'progress-photo');
  const startedItems = startedQ.items.map(i => i.text);
  lockGoals(startedRec, ['coding']);
  const kept = ensureQuests(startedRec, 'u6', '2026-12-30')[0];
  assert.deepEqual(kept.items.map(i => i.text), startedItems,
    'started today list kept');
  assert.deepEqual(kept.goals, ['study']);
  assert.deepEqual(ensureQuests(startedRec, 'u6', '2026-12-31')[0].goals,
    ['coding'], 'new locked goals from tomorrow');
  // Old-format stored quests convert: done items stay done, a
  // fully done old day pays nothing again.
  const old = { xp: 0, game: { goal: 'workout', questsDone: 0, quests: [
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
  const stale = { xp: 0, game: { goal: 'study', quests: [
    { date: '2026-12-30', slot: 0, done: false, items: [
      { kind: 'body', proof: 'progress-photo', text: 'x', done: false },
      { kind: 'study', proof: 'progress-photo', text: 'y', done: false },
      { kind: 'server', proof: 'guild', text: 'z', done: false }],
      lines: ['x', 'y', 'z',
        'Post a proof photo in ﹒progress for each task above'] }] } };
  const upgraded = ensureQuests(stale, 'u1', '2026-12-30')[0];
  assert.equal(upgraded.items.length, 4);
  assert.ok(upgraded.lines.every(l => !/proof photo/i.test(l)));
  // A part-done list keeps its items, but an unfinished guild
  // task (guilds are gone) swaps for a completable server task
  // and old coin fields are dropped unpaid.
  const partDone = { xp: 0, game: { goal: 'study', quests: [
    { date: '2026-12-30', slot: 0, done: false, xp: 50, coins: 20,
      goals: ['study'], items: [
      { kind: 'body', proof: 'progress-photo', text: 'x', done: true,
        paidXp: 8, paidCoins: 3 },
      { kind: 'study', proof: 'progress-photo', text: 'y', done: false },
      { kind: 'server', proof: 'guild', text: 'z', done: false },
      { kind: 'habits', proof: 'progress-photo', text: 'w', done: false }],
      lines: ['x', 'y', 'z', 'w'] }] } };
  const keptList = ensureQuests(partDone, 'u1', '2026-12-30')[0];
  assert.equal(keptList.items.length, 4);
  assert.equal(keptList.items[0].done, true, 'done item stays done');
  assert.notEqual(keptList.items[2].proof, 'guild');
  assert.ok(['help-reply', 'focus-25', 'progress-photo']
    .includes(keptList.items[2].proof), 'swapped to a server task');
  assert.equal('coins' in keptList, false);
  assert.equal('paidCoins' in keptList.items[0], false);
  assert.equal(keptList.lines[2], keptList.items[2].text);
  const png = questCardPng({ username: 'mykrwt', rank: 'E',
    lines: q.lines, proofNote: q.proofNote, xp: 50 });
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
  assert.equal(total, 8 * 7 * 8);
  // Difficulty scales with rank for every goal; study 1h -> 6h,
  // workout 30min light -> 2h split hard training.
  for (const g of GOALS) {
    const mins = ranks.map(r => QUEST_BANK[g][r][0].minutes);
    assert.deepEqual(mins, [...mins].sort((a, b) => a - b), g);
    assert.ok(mins.at(-1) > mins[0], g);
  }
  assert.equal(QUEST_BANK.study.E[0].minutes, 60);
  assert.equal(QUEST_BANK.study.SS[0].minutes, 360);
  assert.match(QUEST_BANK.study.E[0].text, /1 hour/);
  assert.match(QUEST_BANK.study.SS[0].text, /6 hours/);
  assert.equal(QUEST_BANK.workout.E[0].minutes, 30);
  assert.equal(QUEST_BANK.workout.SS[0].minutes, 120);
  // Rotation: 30 days at E rank study, the study and workout tasks
  // never repeat within any 8 days in a row; a task returns only
  // once its pool is exhausted, least-recent first.
  const rec = { xp: 0, game: { goal: 'study', questsDone: 0 } };
  const ids = [], workoutIds = [];
  for (let d = 0; d < 30; d++) {
    const date = new Date(Date.UTC(2027, 0, 1 + d)).toISOString().slice(0, 10);
    const q = ensureQuests(rec, 'u1', date)[0];
    ids.push(q.items[1].taskId); workoutIds.push(q.items[0].taskId);
    // Same day again: identical list, history not re-recorded.
    const hist = [...rec.game.recentTasks];
    assert.deepEqual(ensureQuests(rec, 'u1', date)[0].items.map(i => i.taskId),
      q.items.map(i => i.taskId));
    assert.deepEqual(rec.game.recentTasks, hist);
  }
  for (let i = 0; i + 8 <= workoutIds.length; i++)
    assert.equal(new Set(workoutIds.slice(i, i + 8)).size, 8,
      `workout repeat inside rotation window at ${i}`);
  assert.equal(new Set(ids.slice(0, 8)).size, 8); // full pool first
  for (let i = 0; i + 8 <= ids.length; i++)
    assert.equal(new Set(ids.slice(i, i + 8)).size, 8,
      `repeat inside rotation window at ${i}: ${ids.slice(i, i + 8)}`);
  assert.equal(ids[8], ids[0]); // exhausted -> least recent returns
  assert.ok(rec.game.recentTasks.length <= 32);
  // Rank-up does not hand back yesterday's action at bigger hours.
  const recent = ['study:E:3'];
  assert.notEqual(pickBankTask(QUEST_BANK.study.D, recent, 3).index, 3);
  // Regeneration cannot bring the replaced task back.
  const sw = { xp: 0, game: { goal: 'workout', questsDone: 0 } };
  const first = ensureQuests(sw, 'u2', '2027-02-01')[0];
  const again = ensureQuests(sw, 'u2', '2027-02-01',
    { regenerate: true })[0];
  assert.notEqual(again.items[0].taskId, first.items[0].taskId);
  assert.notEqual(again.items[1].taskId, first.items[1].taskId);
});

import stickyModule from '../src/modules/sticky.js';
test('sticky photo only: progress + bump', () => {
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

// Info/streak cards render; embed-only notices keep their text
// with no photo underneath (one-format rule).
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
  const p = cardPayload(ctx, { flags: 64, title: 'quest goals',
    desc: '» Locked goals: **Study**' });
  assert.equal(p.flags, 64);
  assert.equal(p.embeds[0].description, '» Locked goals: **Study**',
    'embed text kept');
  assert.equal(p.embeds[0].image, undefined, 'no photo under embed');
  assert.equal(p.files, undefined, 'embed only (da format audit)');
});

// /profile is plain (2026-12-31): hunter card only, optional
// user, no edit/shop/perks. Stale edit/shop buttons answer
// clearly and change nothing.
import profileModule from '../src/modules/profile.js';
test('plain /profile: hunter card only, stale edit/shop buttons dead', async () => {
  assert.equal(welcomeCardPng({ username: 'mykrwt' })
    .subarray(1, 4).toString(), 'PNG');
  assert.equal(hunterCardPng({ username: 'mykrwt', rank: 'D',
    goals: ['study', 'coding'], questsDone: 12 })
    .subarray(1, 4).toString(), 'PNG');
  const db = { users: {
    u1: { xp: 300, game: { lockedGoals: ['study'], questsDone: 3,
      coins: 40, card: { bio: 'old bio' } } },
    u2: { xp: 0 } } };
  const ctx = { getDb: () => db, save: () => {},
    user: (id) => (db.users[id] ??= { xp: 0 }),
    config: { supporterHelpTarget: 50, supporterLearnTarget: 3 },
    embed: (t, d, o = {}) => ({ title: t, description: d, ...o }),
    buttons: (...r) => r, roleOf: () => null, SEP: '---' };
  const runProfile = async (invoker, target) => {
    let out = null, deferred = false;
    await profileModule.onCommand({ commandName: 'profile',
      user: invoker,
      guild: { members: { cache: new Map(), fetch: async () => null } },
      options: { getUser: () => target },
      deferReply: async () => { deferred = true; },
      editReply: async (pl) => { out = pl; },
      reply: async (pl) => { out = pl; } }, ctx);
    return { out, deferred };
  };
  // Own profile (no user option): card only, no embed/components.
  const self = await runProfile({ id: 'u1', username: 'da' }, null);
  assert.equal(self.deferred, true, 'instant ack first');
  assert.deepEqual(self.out.files.map(f => f.name), ['hunter-card.png']);
  assert.ok(self.out.files[0].attachment.length > 1000);
  assert.deepEqual(self.out.embeds, []);
  assert.equal(self.out.components, undefined);
  assert.deepEqual(self.out.allowedMentions, { parse: [] });
  // Someone else's profile renders the same plain card.
  const other = await runProfile({ id: 'u2', username: 'x' },
    { id: 'u1', username: 'da' });
  assert.deepEqual(other.out.files.map(f => f.name), ['hunter-card.png']);
  assert.deepEqual(other.out.files[0].attachment,
    self.out.files[0].attachment, 'same saved state, same card');
  // Not-started member still gets a card, not an error.
  const fresh = await runProfile({ id: 'u2', username: 'x' }, null);
  assert.deepEqual(fresh.out.files.map(f => f.name), ['hunter-card.png']);
  // Bots have no profile.
  const bot = await runProfile({ id: 'u1', username: 'da' },
    { id: 'b1', username: 'bot', bot: true });
  assert.equal(bot.out.flags, 64);
  assert.match(bot.out.embeds[0].description, /Bots do not have/);
  assert.equal(bot.out.files, undefined);
  // Stale profile edit/shop buttons: clear answer, no state change.
  for (const customId of ['profile:edit:bio:u1', 'profile:shop:u1']) {
    let out = null;
    assert.equal(await profileModule.onButton({ customId,
      user: { id: 'u1', username: 'da' },
      reply: async (pl) => { out = pl; } }, ctx), true, customId);
    assert.equal(out.flags, 64);
    assert.match(out.embeds[0].description, /old card/);
    assert.match(out.embeds[0].description, /\/profile/);
  }
  assert.equal(db.users.u1.game.card.bio, 'old bio', 'nothing edited');
  assert.equal(db.users.u1.game.coins, 40, 'nothing charged');
  assert.equal(profileModule.onModal, undefined, 'no edit modal left');
});

import { readFileSync } from 'node:fs';
import { isOldQuestGuideMessage, cleanupOldQuestGuides }
  from '../src/modules/game.js';
test('no morning guide embed; boot cleanup deletes only old guide embeds', async () => {
  const src = readFileSync(new URL('../src/modules/game.js', import.meta.url), 'utf8');
  // Morning tick posts quest cards only — no guide embed send left.
  assert.doesNotMatch(src, /const GUIDE|ctx\.embed\('daily quest|daily-quest\.png/);
  assert.match(src, /questPayload\(user, q, \{ ping: true, guild, ctx \}\)/);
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
