// Permanent safe-area guard (da, 2026-12-30): every card type
// renders with worst-case inputs (long/Hindi names, max bio and
// title, big numbers, 8 long quest tasks, empty states) and the
// test FAILS if any drawn text box crosses the card's safe rect
// — text can never merge with a border again without CI noise.
// Also locks the one-format rule: cardPayload is embed-only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hunterCardPng, rankUpCardPng, questCardPng, questOptionsCardPng,
  infoCardPng,
  streakFrameCardPng, profileEditCardPng, coinsCardPng,
  shopFrameCardPng, welcomeCardPng,
  guildInviteCardPng, levelUpCardPng, guildInfoCardPng,
  topGuildsCardPng, leaderboardCardPng, supporterCardPng,
  helpCardPng, statsCardPng, guildMembersCardPng,
  beginSafeAreaCapture, endSafeAreaCapture,
} from '../src/lib/playerCard.js';
import { cardPayload } from '../src/lib/cardReply.js';

const LONG = 'averyverylongusername_x';
const HINDI = 'मयंकसिंहरावत_दिल्ली';
const MAX_BIO = 'x'.repeat(120);
const MAX_TITLE = 'Grandmaster of the northern shadow realm guild';
const BIG = 1234567;

// safe rects: inside the visible panel/border with margin
const FRAME = { x: 220, y: 110, w: 1160, h: 700 };       // 1600x900
const FRAME_TALL = { x: 220, y: 110, w: 1160, h: 840 };  // 1600x1040
const HUNTER = { x: 24, y: 16, w: 1112, h: 512 };        // 1160x544
const RANKUP = { x: 720, y: 430, w: 700, h: 210 };       // panel 1600x800
const PANEL_QUEST = { x: 690, y: 390, w: 760, h: 270 };
const PANEL_STREAK = { x: 740, y: 360, w: 720, h: 380 };
const PANEL_SHOP = { x: 780, y: 390, w: 640, h: 260 };

function check(name, safe, render) {
  beginSafeAreaCapture(safe);
  const png = render();
  const bad = endSafeAreaCapture();
  assert.ok(Buffer.isBuffer(png) && png.length > 1000, `${name}: png`);
  assert.deepEqual(bad, [],
    `${name}: text outside safe area ${JSON.stringify(bad)}`);
}
const pngH = (buf) => buf.readUInt32BE(20);

test('safe area: hunter card worst case + empty', () => {
  for (const username of [LONG, HINDI])
    check(`hunter ${username}`, HUNTER, () => hunterCardPng({
      username, level: 161, rank: 'SS★12', streak: 365,
      xp: 137755, xpNext: 140000, coins: BIG, prestige: 12,
      guild: 'The Extremely Long Guild Name Of Shadows',
      bio: MAX_BIO, title: MAX_TITLE }));
  check('hunter empty', HUNTER, () => hunterCardPng({
    username: 'new', notStarted: true }));
});

test('safe area: rank-up card worst case', () => {
  check('rankup', RANKUP, () => rankUpCardPng({
    username: HINDI, level: 161, oldRank: 'S', rank: 'SS',
    xp: 137755, xpNext: 140000 }));
});

test('safe area: quest panel 8 long tasks + done', () => {
  const tasks = Array.from({ length: 8 }, (_, i) =>
    `Task ${i + 1}: finish the whole physics chapter with derivations, ` +
    'twenty practice questions and a timed revision round today');
  check('quest8', PANEL_QUEST, () => questCardPng({
    username: HINDI, lines: tasks, xp: 90, coins: 40,
    proofNote: 'Post proof in #progress — no proof, no XP.' }));
  check('quest-done', PANEL_QUEST, () => questCardPng({
    username: LONG, lines: tasks, done: true,
    note: '+90 XP · +40 coins in total · Level up: level 161' }));
});

test('safe area: quest list panel, all 16 goals', () => {
  check('quest-list', { x: 700, y: 360, w: 690, h: 400 }, () =>
    questOptionsCardPng({ username: HINDI, firstTime: false,
      goals: Array.from({ length: 16 }, (_, i) =>
        ({ id: `g${i}`, label: `Mindfulness ${i + 1}` })),
      selected: ['g0', 'g1', 'g15'] }));
});

test('safe area: stickies, streak, coins, welcome, info', () => {
  check('streak', PANEL_STREAK, () => streakFrameCardPng({
    username: HINDI, count: 365, best: 365, doneToday: true }));
  check('streak-empty', PANEL_STREAK, () => streakFrameCardPng({
    username: LONG, count: 0, best: 0 }));
  check('coins', { x: 700, y: 350, w: 730, h: 380 }, () => coinsCardPng({
    username: HINDI, coins: BIG, earnedToday: BIG }));
  // Welcome template 1455x727: text stays in the right-hand
  // placeholder bars, never over the artwork.
  check('welcome', { x: 780, y: 300, w: 375, h: 300 },
    () => welcomeCardPng({ username: HINDI, memberCount: 12345 }));
  check('welcome-long', { x: 780, y: 300, w: 375, h: 300 },
    () => welcomeCardPng({ username: LONG, memberCount: BIG }));
  check('info', FRAME, () => infoCardPng({
    title: 'server guide',
    lines: Array.from({ length: 10 }, () =>
      'A very long guide line that keeps going and going here'),
    footer: 'Full text is in the message above this card image' }));
});

test('safe area: profile edit + shop worst case', () => {
  check('profile-edit', FRAME, () => profileEditCardPng({
    username: HINDI, coins: BIG,
    owned: [{ name: 'Card photo' }, { name: 'Prestige star' },
      { name: 'Name colour' }, { name: 'Avatar ring' }] }));
  check('shop', PANEL_SHOP, () => shopFrameCardPng({
    coins: BIG,
    items: Array.from({ length: 4 }, (_, i) => ({
      id: `i${i}`, icon: '★', price: 1000000,
      name: `Extremely long perk name number ${i + 1}`,
      use: 'A long description of exactly what this perk does for you' })),
    owned: ['i0', 'i1'] }));
});

test('one format: cardPayload is embed-only, edit clears photo', () => {
  const ctx = { embed: (title, desc, opts = {}) =>
    ({ title, description: desc, ...opts }) };
  const p = cardPayload(ctx, { title: 'help', desc: 'commands here',
    lines: ['help'], name: 'help.png' });
  assert.equal(p.embeds.length, 1);
  assert.equal(p.files, undefined);
  assert.equal(p.embeds[0].image, undefined);
  const e = cardPayload(ctx, { title: 'x', desc: 'y', edit: true });
  assert.deepEqual(e.attachments, []);
});

test('safe area: guild invite panel worst case', () => {
  // da panel 1600x800: guild bar + Leader/Members/Level lines on
  // the right; text must stay inside that detail area.
  check('guild-invite', { x: 700, y: 420, w: 800, h: 320 },
    () => guildInviteCardPng({
      guildName: 'The Extremely Long Guild Name Of Shadows',
      leaderName: HINDI, members: 30, level: 161 }));
  check('guild-invite-long', { x: 700, y: 420, w: 800, h: 320 },
    () => guildInviteCardPng({
      guildName: 'मयंकसिंहरावत_दिल्ली_गिल्ड',
      leaderName: LONG, members: 1, level: 0 }));
});

test('safe area: da panels worst case (2026-12-30)', () => {
  check('levelup', { x: 720, y: 400, w: 700, h: 290 }, () =>
    levelUpCardPng({ username: HINDI, oldLevel: 160, level: 161,
      xp: 137755, xpNext: 140000 }));
  check('guild-info', { x: 720, y: 400, w: 760, h: 340 }, () =>
    guildInfoCardPng({ name: 'The Extremely Long Guild Name Of Shadows',
      leader: LONG, members: 30, level: 161, xp: BIG }));
  const rows5 = Array.from({ length: 5 }, (_, i) => ({
    name: i % 2 ? HINDI : `${LONG} [SS Rank]`, xp: BIG - i, level: 161 - i }));
  check('top-guilds', { x: 770, y: 390, w: 680, h: 340 }, () =>
    topGuildsCardPng({ rows: rows5 }));
  check('top-guilds-empty', { x: 770, y: 390, w: 680, h: 340 }, () =>
    topGuildsCardPng({ rows: [] }));
  check('leaderboard', { x: 770, y: 300, w: 690, h: 450 }, () =>
    leaderboardCardPng({ rows: rows5 }));
  check('leaderboard-empty', { x: 770, y: 300, w: 690, h: 450 }, () =>
    leaderboardCardPng({ rows: [] }));
  check('supporter', { x: 660, y: 470, w: 780, h: 200 }, () =>
    supporterCardPng({ username: HINDI, since: '30 Dec 2026' }));
  check('help-panel', { x: 800, y: 380, w: 640, h: 340 }, () =>
    helpCardPng({}));
  check('stats-panel', { x: 840, y: 390, w: 560, h: 340 }, () =>
    statsCardPng({ level: 161, xp: BIG, coins: BIG, streak: 365,
      questsDone: 12345 }));
  check('guild-members', { x: 700, y: 330, w: 760, h: 330 }, () =>
    guildMembersCardPng({
      name: 'The Extremely Long Guild Name Of Shadows',
      rows: Array.from({ length: 5 }, (_, i) => ({
        name: i % 2 ? HINDI : LONG, leader: i === 0,
        rank: 'SS', level: 161 })) }));
  check('guild-members-empty', { x: 700, y: 330, w: 760, h: 330 },
    () => guildMembersCardPng({ name: 'Guild', rows: [] }));
});
