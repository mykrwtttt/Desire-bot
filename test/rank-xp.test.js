// Ranks, XP and progress photos. No quest system (da,
// 2027-01-02): a progress photo counts for the streak, pays
// 15-25 XP once a day, and gets a check reaction.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rankForXp, nicknameWithRank } from '../src/lib/rank.js';
import { normalizeName, STRUCTURE } from '../src/lib/structure.js';
import { welcomeCardPng, hunterCardPng, infoCardPng,
  streakFrameCardPng, cardTextLines } from '../src/lib/playerCard.js';
import { leaderboardPayload, streakLeaderboardPayload }
  from '../src/lib/systemPages.js';
import { istDateString } from '../src/lib/social.js';
import { isProgressXpPost, applyProgressXp, progressXpCapped }
  from '../src/lib/xp.js';
import xpModule from '../src/modules/xp.js';
import streakModule from '../src/modules/streak.js';
import { findRanksChannel } from '../src/modules/ranks.js';
import stickyModule from '../src/modules/sticky.js';
import { cardPayload } from '../src/lib/cardReply.js';
import profileModule from '../src/modules/profile.js';

test('ranks climb slowly, direct from XP (no levels)', () => {
  assert.equal(rankForXp(0), 'E'); assert.equal(rankForXp(1149), 'E');
  assert.equal(rankForXp(1150), 'D'); assert.equal(rankForXp(7030), 'C');
  assert.equal(rankForXp(33925), 'B'); assert.equal(rankForXp(126825), 'A');
  assert.equal(rankForXp(386080), 'S'); assert.equal(rankForXp(1192550), 'SS');
});

test('nickname bracket rank clear', () => {
  assert.equal(nicknameWithRank('mykrwt', 'E'), 'mykrwt [E Rank]');
  assert.equal(nicknameWithRank('mykrwt [E Rank]', 'S'), 'mykrwt [S Rank]');
});

test('emoji channel names normalize, no quest channel in structure', () => {
  assert.equal(normalizeName('﹒progress'), 'progress');
  const names = STRUCTURE.flatMap(g => g.channels.map(c => c.name));
  assert.ok(names.includes('progress'));
  assert.ok(!names.includes('quest'), 'quest channel deleted');
  assert.ok(!names.includes('guild') && !names.includes('guilds'));
  assert.equal(new Set(names).size, names.length);
});

test('cards render', () => {
  assert.equal(welcomeCardPng('mykrwt').subarray(1, 4).toString(), 'PNG');
  assert.equal(hunterCardPng({ username: 'mykrwt', rank: 'D', xp: 1200,
    xpNext: 7030 }).subarray(1, 4).toString(), 'PNG');
});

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
  assert.match(slb.embeds[0].footer, /Your position: #7 of 7/);
  const empty = await streakLeaderboardPayload(ctx, { users: {} }, 'u1');
  assert.match(empty.embeds[0].footer, /start Day 1/);
});

test('progress XP pays 15-25 once a day, on the first photo', () => {
  const p = { xp: 90 };
  const g0 = applyProgressXp(p, '2027-01-02', 25);
  assert.equal(g0.ok, true); assert.equal(g0.xp, 25); assert.equal(p.xp, 115);
  assert.equal(progressXpCapped(p, '2027-01-02'), true);
  assert.equal(applyProgressXp(p, '2027-01-02', 25).ok, false);
  assert.equal(p.xp, 115);
  // Next day pays again; missing days never take XP away.
  assert.equal(progressXpCapped(p, '2027-01-03'), false);
  assert.equal(applyProgressXp(p, '2027-01-03', 20).xp, 20);
  assert.equal(p.xp, 135);
});

test('progress-photo XP module + ranks channel lookup', async () => {
  const photo = { name: 'win.png', size: 50000, contentType: 'image/png' };
  assert.equal(isProgressXpPost({ inProgress: true, attachments: [photo] }), true);
  assert.equal(isProgressXpPost({ inProgress: false, attachments: [photo] }), false);
  assert.equal(isProgressXpPost({ inProgress: true, attachments: [] }), false);
  assert.equal(isProgressXpPost({ inProgress: true,
    attachments: [{ name: 'clip.mp4', contentType: 'video/mp4' }] }), false);
  const rec = { xp: 0, lastXpAt: 0 };
  const ctx = { config: { xpCooldownSec: 60, xpMin: 15, xpMax: 25 },
    getDb: () => ({ users: { u1: rec } }),
    user: () => rec, save: () => {},
    embed: (t, d) => ({ title: t, description: d }),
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
  assert.ok(rec.xp >= 15 && rec.xp <= 25,
    'first progress photo of the day pays 15-25 XP');
  const after = rec.xp; rec.lastXpAt = 0;
  await xpModule.onMessage(msg('p1',
    [{ name: 'win2.png', size: 50001, contentType: 'image/png' }], ''), ctx);
  assert.equal(rec.xp, after, 'second photo same day pays no XP');
  const ranksCh = { id: 'r1', name: '﹒ranks', isTextBased: () => true };
  const guild = { channels: { cache: new Map(
    [['r1', ranksCh], ['c1', { id: 'c1', name: 'chat', isTextBased: () => true }]]) } };
  assert.equal(findRanksChannel(guild, { channelOf: () => null }), ranksCh);
  assert.equal(findRanksChannel({ channels: { cache: new Map() } },
    { channelOf: () => null }), null);
});

test('progress photo counts streak and gets a check reaction', async () => {
  const rec = { xp: 0 };
  const reactions = [], replies = [];
  const ctx = { user: () => rec, save: () => {},
    channelId: (g, k) => k === 'progress' ? 'p1' : '',
    embed: (t, d, o = {}) => ({ title: t, description: d, ...o }),
    SEP: '━'.repeat(12) };
  const msg = {
    author: { id: 'u1', username: 'da' }, member: null, guild: {},
    channel: { id: 'p1', parentId: null }, content: '',
    createdAt: new Date(),
    attachments: new Map([['0', { name: 'work.png', size: 50000,
      contentType: 'image/png', width: 1080, height: 1080 }]]),
    react: async (e) => { reactions.push(e); },
    reply: async (pl) => { replies.push(pl); return { delete: async () => {} }; },
  };
  await streakModule.onMessage(msg, ctx);
  assert.equal(rec.progressStreak.count, 1, 'Day 1');
  assert.deepEqual(reactions, ['✅'], 'check reaction only');
  assert.equal(replies.length, 1, 'streak card once');
  // Same photo reposted same day: still Day 1, no new streak card.
  await streakModule.onMessage(msg, ctx);
  assert.equal(rec.progressStreak.count, 1);
  assert.equal(replies.length, 1, 'streak card still once per day');
});

test('sticky photo only: progress + bump', () => {
  stickyModule.ctx = { config: {}, SEP: '---',
    embed: (t, d, o = {}) => ({ data: { title: t }, title: t,
      description: d, ...o }),
    channelId: (g, k) => k === 'progress' ? 'p1' : '' };
  const payload = stickyModule.payloadFor({ id: 'p1', guild: {} });
  assert.equal(payload.embeds.length, 1, 'single photo embed');
  assert.equal(payload.embeds[0].image, 'attachment://progress-sticky.webp');
  assert.equal(payload.embeds[0].title, '');
  assert.equal(payload.embeds[0].description, '');
  assert.equal(payload.files[0].name, 'progress-sticky.webp');
  assert.ok(payload.files[0].attachment.length > 1000);
  stickyModule.ctx = { config: {}, SEP: '---',
    embed: (t, d, o = {}) => ({ data: { title: t }, title: t,
      description: d, ...o }),
    buttons: (...r) => r,
    channelId: (g, k) => k === 'bump' ? 'b1' : '' };
  const bump = stickyModule.payloadFor({ id: 'b1', guild: {} });
  assert.equal(bump.embeds.length, 1, 'single photo embed');
  assert.equal(bump.embeds[0].image, 'attachment://bump-sticky.webp');
  assert.equal(bump.files[0].name, 'bump-sticky.webp');
  assert.deepEqual(bump.components,
    [[{ kind: 'link', label: 'Vote on Top.gg',
      url: 'https://top.gg/discord/servers/924368700910927872' }]]);
});

test('info card + card payload + purple streak card render', () => {
  assert.equal(infoCardPng({ title: 'supporter progress',
    lines: ['Help 12 / 50', 'Resources 1 / 3'] })
    .subarray(1, 4).toString(), 'PNG');
  assert.equal(streakFrameCardPng({ username: 'da', count: 7, best: 12 })
    .subarray(1, 4).toString(), 'PNG');
  assert.deepEqual(cardTextLines('━'.repeat(12) +
    '\n\n» **Day 3** in #progress\n\n[link](https://x.example)'),
    ['Day 3 in #progress', 'link']);
  const ctx = { embed: (t, d, o = {}) => ({ title: t, description: d, ...o }) };
  const p = cardPayload(ctx, { flags: 64, title: 'streak', desc: '» Day 3' });
  assert.equal(p.embeds[0].description, '» Day 3');
  assert.equal(p.embeds[0].image, undefined, 'no photo under embed');
  assert.equal(p.files, undefined, 'embed only (da format audit)');
});

test('plain /profile: hunter card only, stale edit/shop buttons dead', async () => {
  const db = { users: { u1: { xp: 300 }, u2: { xp: 0 } } };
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
  const self = await runProfile({ id: 'u1', username: 'da' }, null);
  assert.equal(self.deferred, true, 'instant ack first');
  assert.deepEqual(self.out.files.map(f => f.name), ['hunter-card.png']);
  assert.deepEqual(self.out.embeds, []);
  assert.deepEqual(self.out.allowedMentions, { parse: [] });
  const other = await runProfile({ id: 'u2', username: 'x' },
    { id: 'u1', username: 'da' });
  assert.deepEqual(other.out.files[0].attachment,
    self.out.files[0].attachment, 'same saved state, same card');
  const bot = await runProfile({ id: 'u1', username: 'da' },
    { id: 'b1', username: 'bot', bot: true });
  assert.equal(bot.out.flags, 64);
  assert.match(bot.out.embeds[0].description, /Bots do not have/);
  for (const customId of ['profile:edit:bio:u1', 'profile:shop:u1']) {
    let out = null;
    assert.equal(await profileModule.onButton({ customId,
      user: { id: 'u1', username: 'da' },
      reply: async (pl) => { out = pl; } }, ctx), true, customId);
    assert.match(out.embeds[0].description, /old card/);
  }
  assert.equal(profileModule.onModal, undefined, 'no edit modal left');
});
