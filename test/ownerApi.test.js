import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keyOk, payloadsFrom } from '../src/lib/ownerApi.js';

test('owner api auth', () => {
  assert.ok(keyOk('Bearer abc123', 'abc123'));
  assert.ok(!keyOk('Bearer abc124', 'abc123'));
  assert.ok(!keyOk('abc123', 'abc123'));
  assert.ok(!keyOk(undefined, 'abc123'));
  assert.ok(!keyOk('Bearer abc123', ''));
});

test('owner api payloads', () => {
  const p = payloadsFrom({ contents: ['ye done', '@everyone test'] });
  assert.equal(p.length, 2);
  assert.deepEqual(p[1].allowedMentions, { parse: [] }); // mass ping impossible
  const e = payloadsFrom({ embed: { title: 'report', description: 'sab done' } });
  assert.equal(e.length, 1);
  assert.throws(() => payloadsFrom({}));
  assert.throws(() => payloadsFrom({ content: '   ' }));
  assert.throws(() => payloadsFrom({ embed: {} }));
});

test('owner api rich embed banner buttons same message', () => {
  const p = payloadsFrom({
    content: 'welcome',
    banner: true,
    embed: { title: 'Welcome to Desire', description: 'first quest' },
    buttons: [{ label: 'Start quest', url: 'https://discord.com/channels/1/2' }],
  });
  assert.equal(p.length, 1); // ek hi message, repeat ni
  assert.equal(p[0].content, 'welcome');
  assert.equal(p[0].embeds.length, 1);
  assert.equal(p[0].files.length, 1);
  assert.equal(p[0].components.length, 1);
  assert.throws(() => payloadsFrom({ buttons: [{ label: 'x', url: 'http://bad' }] }));
});

import { startOwnerApi } from '../src/lib/ownerApi.js';
test('owner api dm route removed', async () => {
  process.env.BREW_API_KEY = 'testkey';
  process.env.BREW_API_PORT = '0';
  const client = { user: { tag: 'Desire#4226' }, guilds: { cache: new Map() } };
  const server = startOwnerApi(client, { guildId: '1' }, { channelOf: () => null });
  await new Promise(r => server.on('listening', r));
  const port = server.address().port;
  const dm = await fetch(`http://127.0.0.1:${port}/dm`, {
    method: 'POST', headers: { authorization: 'Bearer testkey', 'content-type': 'application/json' },
    body: JSON.stringify({ content: 'hi' }),
  });
  assert.equal(dm.status, 404);
  const health = await fetch(`http://127.0.0.1:${port}/health`);
  assert.equal(health.status, 200);
  server.close();
});

import { finishPhotoVerdict } from '../src/modules/game.js';
import { istDateString } from '../src/lib/social.js';

// Regression (da, 2026-12-31): a help-screenshot progress photo
// matched the server help task (kind 'server', proof
// 'help-reply') but never ticked it, because the verdict only
// completed progress-photo items. Match=true must tick THE
// matched task whatever its proof type, exactly once.
function verdictHarness(items, xp = 0) {
  const rec = { xp, game: { lockedGoals: ['study'], goals: ['study'],
    quests: [{ date: istDateString(), xp: 50, partialPay: true,
      goals: ['study'], items }] } };
  const ctx = { user: () => rec, save: () => {},
    channelOf: () => null, getDb: () => ({ users: { u1: rec } }) };
  const msg = { id: 'm1', author: { id: 'u1' }, member: null,
    guild: null, createdAt: new Date(), react: async () => {} };
  return { rec, ctx, msg, items };
}
const questItems = () => [
  { kind: 'workout', proof: 'progress-photo', text: 'w', done: false },
  { kind: 'study', proof: 'progress-photo', text: 's', done: false },
  { kind: 'server', proof: 'help-reply', text: 'help', done: false },
  { kind: 'habits', proof: 'progress-photo', text: 'h', done: false },
];

test('photo verdict kind=server ticks help-reply task, XP once', async () => {
  const { rec, ctx, msg, items } = verdictHarness(questItems());
  assert.equal(await finishPhotoVerdict(msg, ctx,
    { kind: 'server', key: 'photo:help1' }), true);
  assert.equal(items[2].done, true, 'help task ticked from photo');
  assert.deepEqual(items.map(i => i.done),
    [false, false, true, false], 'only the matched task ticks');
  assert.equal(rec.xp, 8, 'one task share paid');
  // Same verdict again / already-done task: never double-pay.
  assert.equal(await finishPhotoVerdict(msg, ctx,
    { kind: 'server', key: 'photo:help2' }), false);
  assert.equal(rec.xp, 8);
});

test('photo verdict kind=help alias ticks server help task', async () => {
  const { rec, ctx, msg, items } = verdictHarness(questItems());
  assert.equal(await finishPhotoVerdict(msg, ctx,
    { kind: 'help', key: 'photo:help3' }), true);
  assert.equal(items[2].done, true);
  assert.equal(rec.xp, 8);
});

test('photo verdict goal kind ticks that goal task only', async () => {
  const { rec, ctx, msg, items } = verdictHarness(questItems());
  assert.equal(await finishPhotoVerdict(msg, ctx,
    { kind: 'study', key: 'photo:study1' }), true);
  assert.deepEqual(items.map(i => i.done),
    [false, true, false, false]);
  assert.equal(rec.xp, 8);
  assert.equal(await finishPhotoVerdict(msg, ctx,
    { kind: 'study', key: 'photo:study2' }), false,
    'already-done goal task does not tick/pay again');
  assert.equal(rec.xp, 8);
});

test('photo verdict kind=null: photo task first, then sole open task', async () => {
  const a = verdictHarness(questItems());
  assert.equal(await finishPhotoVerdict(a.msg, a.ctx,
    { kind: null, key: 'photo:any1' }), true);
  assert.deepEqual(a.items.map(i => i.done),
    [true, false, false, false], 'progress-photo task ticks first');
  // All photo tasks done, one server task left: it ticks.
  const items = questItems().map(i =>
    i.proof === 'progress-photo' ? { ...i, done: true } : i);
  const b = verdictHarness(items);
  assert.equal(await finishPhotoVerdict(b.msg, b.ctx,
    { key: 'photo:any2' }), true);
  assert.equal(b.items[2].done, true);
  assert.equal(b.rec.xp, 26, 'last task pays share + completion bonus');
  // Several non-photo tasks open: never guess.
  const many = questItems().map(i =>
    i.proof === 'progress-photo' ? { ...i, done: true } : i);
  many[3] = { kind: 'server', proof: 'focus-25', text: 'f', done: false };
  const c = verdictHarness(many);
  assert.equal(await finishPhotoVerdict(c.msg, c.ctx,
    { key: 'photo:any3' }), false);
  assert.deepEqual(c.items.map(i => i.done),
    [true, true, false, false], 'nothing guessed, nothing ticked');
  assert.equal(c.rec.xp, 0);
});
