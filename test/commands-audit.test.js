import test from 'node:test';
import assert from 'node:assert/strict';
import { COMMANDS } from '../src/lib/commands.js';
import { COMMAND_ACCESS } from '../src/lib/access.js';
import { MODULES } from '../src/modules/index.js';
import game from '../src/modules/game.js';
import { questCardPng, hunterCardPng } from '../src/lib/playerCard.js';
import { readFileSync } from 'node:fs';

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

test('cards render smooth template overlay PNGs', () => {
  assert.equal(hunterCardPng({ username: 'mykrwt', level: 5, rank: 'E' })
    .subarray(1, 4).toString(), 'PNG');
  assert.equal(questCardPng({ username: 'mykrwt', quest: 'Post progress photo' })
    .subarray(1, 4).toString(), 'PNG');
});
