// Permanent safe-area guard (da, 2026-12-30): every kept card
// type renders with worst-case inputs (long/Hindi names, all 16
// locked goals, big numbers, 8 long quest tasks, empty states)
// and the test FAILS if any drawn text box crosses the card's
// safe rect — text can never merge with a border again without
// CI noise. Also locks the one-format rule: cardPayload is
// embed-only. Coins/shop/guild/profile-edit/quest-options/stats
// cards were removed in the 2026-12-31 simplification.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hunterCardPng, rankUpCardPng, questCardPng,
  infoCardPng, streakFrameCardPng, welcomeCardPng,
  leaderboardCardPng, streakLeaderboardCardPng,
  supporterCardPng, helpCardPng,
  beginSafeAreaCapture, endSafeAreaCapture,
} from '../src/lib/playerCard.js';
import { GOALS } from '../src/lib/game.js';
import { cardPayload } from '../src/lib/cardReply.js';

const LONG = 'averyverylongusername_x';
const HINDI = 'मयंकसिंहरावत_दिल्ली';
const BIG = 1234567;

// safe rects: inside the visible panel/border with margin
const FRAME = { x: 220, y: 110, w: 1160, h: 700 };       // 1600x900
const HUNTER = { x: 90, y: 190, w: 1380, h: 520 };       // 1600x800
const RANKUP = { x: 760, y: 380, w: 680, h: 295 };       // panel 1600x800
const PANEL_QUEST = { x: 690, y: 390, w: 760, h: 270 };
const PANEL_STREAK = { x: 730, y: 340, w: 730, h: 400 };

function check(name, safe, render) {
  beginSafeAreaCapture(safe);
  const png = render();
  const bad = endSafeAreaCapture();
  assert.ok(Buffer.isBuffer(png) && png.length > 1000, `${name}: png`);
  assert.deepEqual(bad, [],
    `${name}: text outside safe area ${JSON.stringify(bad)}`);
}

test('safe area: hunter card worst case + empty', () => {
  for (const username of [LONG, HINDI])
    check(`hunter ${username}`, HUNTER, () => hunterCardPng({
      username, rank: 'SS', streak: 365,
      xp: 1192550, xpNext: 1192550, pct: 100,
      goals: GOALS, questsDone: BIG }));
  check('hunter empty', HUNTER, () => hunterCardPng({
    username: 'new', notStarted: true }));
  check('hunter no goals yet', HUNTER, () => hunterCardPng({
    username: LONG, rank: 'E', goals: [], questsDone: 0 }));
});

test('safe area: rank-up card worst case', () => {
  check('rankup', RANKUP, () => rankUpCardPng({
    username: HINDI, oldRank: 'S', rank: 'SS' }));
});

test('safe area: quest panel 8 long tasks + done', () => {
  const tasks = Array.from({ length: 8 }, (_, i) =>
    `Task ${i + 1}: finish the whole physics chapter with derivations, ` +
    'twenty practice questions and a timed revision round today');
  check('quest8', PANEL_QUEST, () => questCardPng({
    username: HINDI, lines: tasks, xp: 90,
    proofNote: 'Post proof in #progress — no proof, no XP.' }));
  check('quest-done', PANEL_QUEST, () => questCardPng({
    username: LONG, lines: tasks, done: true,
    note: '+90 XP in total · New rank: Rank SS' }));
});

test('safe area: streak, welcome, info', () => {
  check('streak', PANEL_STREAK, () => streakFrameCardPng({
    username: HINDI, count: 365, best: 365, doneToday: true }));
  check('streak-empty', PANEL_STREAK, () => streakFrameCardPng({
    username: LONG, count: 0, best: 0 }));
  // Welcome template 1600x800 (da final 2026-12-31): text
  // stays in the big profile circle + name bar on the right.
  check('welcome', { x: 800, y: 320, w: 545, h: 385 },
    () => welcomeCardPng({ username: HINDI }));
  check('welcome-long', { x: 800, y: 320, w: 545, h: 385 },
    () => welcomeCardPng({ username: LONG }));
  check('info', FRAME, () => infoCardPng({
    title: 'server guide',
    lines: Array.from({ length: 10 }, () =>
      'A very long guide line that keeps going and going here'),
    footer: 'Full text is in the message above this card image' }));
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

test('safe area: da panels worst case (2026-12-30)', () => {
  const rows5 = Array.from({ length: 5 }, (_, i) => ({
    name: i % 2 ? HINDI : `${LONG} [SS Rank]`, xp: BIG - i, rank: 'SS' }));
  check('leaderboard', { x: 780, y: 310, w: 690, h: 440 }, () =>
    leaderboardCardPng({ rows: rows5 }));
  check('leaderboard-empty', { x: 780, y: 310, w: 690, h: 440 }, () =>
    leaderboardCardPng({ rows: [] }));
  // Streak leaderboard (da 2027-01-01): big bold name/days,
  // worst case 100,000 / 3,000 days + long/Hindi names.
  const streakRows = [
    { name: LONG, days: 100000 }, { name: HINDI, days: 3000 },
    { name: LONG, days: 365 }, { name: 'kaizen', days: 99 },
    { name: 'ryo', days: 1 }];
  check('streak-leaderboard', { x: 790, y: 295, w: 690, h: 445 }, () =>
    streakLeaderboardCardPng({ rows: streakRows }));
  check('streak-leaderboard-empty', { x: 790, y: 295, w: 690, h: 445 },
    () => streakLeaderboardCardPng({ rows: [] }));
  check('supporter', { x: 680, y: 510, w: 800, h: 220 }, () =>
    supporterCardPng({ username: HINDI, since: '30 Dec 2026' }));
  check('help-panel', { x: 800, y: 380, w: 640, h: 340 }, () =>
    helpCardPng({}));
});
