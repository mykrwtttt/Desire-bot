import test from 'node:test';
import assert from 'node:assert/strict';
import { COMMANDS } from '../src/lib/commands.js';
import { COMMAND_ACCESS } from '../src/lib/access.js';
import { MODULES } from '../src/modules/index.js';
import game from '../src/modules/game.js';
import { questCardPng, hunterCardPng } from '../src/lib/playerCard.js';
import { readFileSync } from 'node:fs';
import { istDateString } from '../src/lib/social.js';

test('every slash command has access + a handler module', () => {
  const handled = new Set(MODULES.flatMap(m => m.commands || []));
  for (const c of COMMANDS) {
    assert.ok(COMMAND_ACCESS[c.name], c.name + ' access');
    assert.ok(handled.has(c.name), c.name + ' handler');
  }
  for (const gone of ['welcome-test', 'leave-test', 'partner-test', 'support-test', 'test'])
    assert.equal(COMMANDS.find(c => c.name === gone), undefined, gone);
});

test('boot never creates or deletes channels', () => {
  const boot = readFileSync(new URL('../src/modules/bootsetup.js', import.meta.url), 'utf8');
  assert.doesNotMatch(boot, /channels\.create|channels\.delete|\.delete\(|setParent|setName/);
});

test('/quest works with no subcommand (real workflow)', async () => {
  const db = { users: {}, guilds: {} };
  const ctx = {
    getDb: () => db, save: () => {},
    user: (id) => (db.users[id] ??= { xp: 0 }),
    embed: (title, description) => ({ title, description }),
    buttons: (...rows) => rows,
    channelOf: () => null, channelId: () => '',
    client: { users: { cache: new Map() } },
  };
  let reply = null;
  const interaction = {
    commandName: 'quest',
    user: { id: 'u1', username: 'da' },
    member: null, guild: { id: 'g1', roles: { cache: new Map() } },
    options: { getSubcommand: (required = true) => {
      if (required) throw new Error('No subcommand');
      return null;
    } },
    reply: async (p) => { reply = p; },
  };
  await game.onCommand(interaction, ctx);
  assert.ok(reply, 'quest replies');
  assert.ok(JSON.stringify(reply).includes('pick your goal'));
  // Pick a goal button, then /quest again shows the quest card.
  let btnReply = null;
  await game.onButton({ customId: 'quest:goal:study',
    user: { id: 'u1', username: 'da' }, member: null,
    deferReply: async () => {}, editReply: async (p) => { btnReply = p; } }, ctx);
  assert.ok(btnReply.files?.[0]?.attachment?.length > 1000, 'quest card image');
  reply = null;
  await game.onCommand(interaction, ctx);
  assert.ok(reply.files?.[0]?.attachment?.length > 1000, 'quest card on /quest');
});

test('/quest-test: admin-only ephemeral preview, no state/reward change', async () => {
  const today = istDateString();
  const db = { users: { u1: { xp: 120, game: { goal: 'study', coins: 40,
    questsDone: 2, quests: [{ date: today, slot: 0, done: false, xp: 50,
      coins: 20, rank: 'E', goal: 'study', proof: 'progress-photo',
      text: 'Study today. Proof: post a progress photo in #progress.' }] } } },
    guilds: {} };
  const before = structuredClone(db);
  let saves = 0;
  const ctx = {
    getDb: () => db, save: () => { saves++; },
    user: (id) => (db.users[id] ??= { xp: 0 }),
    embed: (title, description) => ({ title, description }),
    isAdmin: (member) => !!member?.admin,
  };
  const run = async (admin) => {
    let reply = null;
    await game.onCommand({ commandName: 'quest-test',
      user: { id: 'u1', username: 'da' }, member: { admin },
      options: { getSubcommand: () => null },
      reply: async (p) => { reply = p; } }, ctx);
    return reply;
  };
  const denied = await run(false);
  assert.equal(denied.flags, 64);
  assert.equal(denied.files, undefined, 'no card for non-admin');
  const reply = await run(true);
  assert.equal(reply.flags, 64, 'ephemeral');
  assert.match(reply.content, /Quest test preview/);
  assert.ok(reply.files?.[0]?.attachment?.length > 1000, 'quest card image');
  assert.equal(saves, 0, 'nothing saved');
  assert.deepEqual(db, before, 'XP/coins/quest state untouched');
  const cmd = COMMANDS.find(c => c.name === 'quest-test');
  assert.equal(cmd.default_member_permissions, '8', 'hidden from non-admins');
  assert.equal(COMMAND_ACCESS['quest-test'].tier, 'admin');
});

test('cards render smooth template overlay PNGs', () => {
  assert.equal(hunterCardPng({ username: 'mykrwt', level: 5, rank: 'E' })
    .subarray(1, 4).toString(), 'PNG');
  assert.equal(questCardPng({ username: 'mykrwt', quest: 'Post progress photo' })
    .subarray(1, 4).toString(), 'PNG');
});
