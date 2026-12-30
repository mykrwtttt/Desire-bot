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
  shopFrameCardPng, welcomeCardPng, headerCardPng, pageCardPng,
  guildInviteCardPng,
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
const RANKUP = { x: 36, y: 24, w: 1528, h: 574 };        // 1600x622
const HEADER = { x: 56, y: 24, w: 1048, h: 252 };        // 1160x300
const PAGE = { x: 56, y: 24, w: 1048, h: 496 };          // 1160x544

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

test('safe area: quest card 8 long tasks + 4 tasks', () => {
  const tasks = Array.from({ length: 8 }, (_, i) =>
    `Task ${i + 1}: finish the whole physics chapter with derivations, ` +
    'twenty practice questions and a timed revision round today');
  let h = 0;
  beginSafeAreaCapture({ x: 220, y: 110, w: 1160, h: 100000 });
  const png = questCardPng({ username: HINDI, lines: tasks,
    xp: 50, coins: 20 });
  h = pngH(png);
  const bad = endSafeAreaCapture().filter(b => b.bottom > h - 90);
  assert.deepEqual(bad, [], `quest8: ${JSON.stringify(bad)}`);
  beginSafeAreaCapture({ x: 220, y: 110, w: 1160, h: 100000 });
  const png4 = questCardPng({ username: LONG, lines: tasks.slice(0, 4) });
  const bad4 = endSafeAreaCapture().filter(b => b.bottom > pngH(png4) - 90);
  assert.deepEqual(bad4, [], `quest4: ${JSON.stringify(bad4)}`);
});

test('safe area: quest options with longest notes', () => {
  check('quest-options', FRAME_TALL, () => questOptionsCardPng({
    username: HINDI, firstTime: false,
    goals: Array.from({ length: 12 }, (_, i) =>
      ({ id: `g${i}`, label: `Very long goal label ${i + 1}` })),
    selected: ['g0', 'g1', 'g2'],
    note: 'Tap goals to add or remove them. This card stays open.',
    subnote: 'Changes start from the quest on 2027-01-15. ' +
      '12 goals picked = 8 tasks a day. More goals, more tasks (up to 8).' }));
});

test('safe area: stickies, streak, coins, welcome, info', () => {
  check('streak', FRAME, () => streakFrameCardPng({
    username: HINDI, count: 365, best: 365, doneToday: true }));
  check('streak-empty', FRAME, () => streakFrameCardPng({
    username: LONG, count: 0, best: 0 }));
  check('coins', FRAME, () => coinsCardPng({
    username: HINDI, coins: BIG,
    lines: ['Next perk: Card photo — 1234567 of 2000000 coins',
      'Bump coins in 1h 59m · Vote coins in 11h 59m'] }));
  check('welcome', FRAME, () => welcomeCardPng({
    username: HINDI, memberCount: 12345 }));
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
  check('shop', FRAME_TALL, () => shopFrameCardPng({
    coins: BIG,
    items: Array.from({ length: 4 }, (_, i) => ({
      id: `i${i}`, icon: '★', price: 1000000,
      name: `Extremely long perk name number ${i + 1}`,
      use: 'A long description of exactly what this perk does for you' })),
    owned: ['i0', 'i1'] }));
});

test('safe area: leaderboard header + page worst case', () => {
  check('header', HEADER, () => headerCardPng('leaderboard',
    'Top players by XP across the whole Desire server this season'));
  check('page', PAGE, () => pageCardPng({
    rows: [
      { title: `${LONG} [SS Rank]`, sub: 'Level 161 · Day 365 streak',
        value: '137,755 XP' },
      { title: `${HINDI} [SS Rank]`, sub: 'Level 160 · Day 364 streak',
        value: '136,000 XP' },
      { title: 'member', sub: 'Level 1', value: '10 XP' }],
    footer: 'Page 1 of 9 · Run /quest in #cmds to climb the board' }));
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

test('safe area: guild invite card worst case', () => {
  // Placeholder bars on the 2048x1152 template: text must stay
  // inside the right-hand detail area, never over the sword/art.
  check('guild-invite', { x: 840, y: 240, w: 1060, h: 895 },
    () => guildInviteCardPng({
      inviterName: HINDI, inviterRank: 'SS',
      inviteeName: LONG, inviteeRank: 'E',
      guildName: 'The Extremely Long Guild Name Of Shadows' }));
  check('guild-invite-long', { x: 840, y: 240, w: 1060, h: 895 },
    () => guildInviteCardPng({
      inviterName: LONG, inviterRank: 'D',
      inviteeName: HINDI, inviteeRank: 'SS',
      guildName: 'मयंकसिंहरावत_दिल्ली_गिल्ड' }));
});
