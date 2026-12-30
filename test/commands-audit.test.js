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

test('boot never creates or deletes channels (only ﹒guild exception)', () => {
  const boot = readFileSync(new URL('../src/modules/bootsetup.js', import.meta.url), 'utf8');
  // da 2026-12-30: bot may create ONLY the missing ﹒guild invite
  // channel; every other channel stays da-managed by hand.
  assert.equal((boot.match(/channels\.create/g) || []).length, 1);
  assert.match(boot, /name: '﹒guild'/);
  assert.doesNotMatch(boot, /channels\.delete|setParent|setName/); // role cleanup may delete duplicate/lvl roles only
});

test('da flow: first /quest multi-pick + Start, today list, /quest-list for tomorrow', async () => {
  const db = { users: {}, guilds: {} };
  const ctx = {
    getDb: () => db, save: () => {},
    user: (id) => (db.users[id] ??= { xp: 0 }),
    embed: (title, description, opts = {}) => ({ title, description, ...opts }),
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
  // First /quest (no goals yet): options card, Start quest
  // (disabled until a goal is picked) + 16 goal buttons.
  await game.onCommand(interaction, ctx);
  assert.ok(reply, 'quest replies');
  assert.equal(reply.embeds[0].data.image.url, 'attachment://quest-options.png');
  assert.equal(reply.files[0].name, 'quest-options.png');
  assert.equal(reply.components.flat().length, 17, 'start + 16 goals');
  assert.equal(reply.components.flat()[0].customId, 'quest:start:u1');
  assert.equal(reply.components.flat()[0].disabled, true);
  // Tap goals one by one: the card stays open every time, picks
  // light up, tapping again removes one. No quest yet.
  let btnReply = null;
  const tap = async (customId) => {
    btnReply = null;
    await game.onButton({ customId,
      user: { id: 'u1', username: 'da' }, member: null,
      deferUpdate: async () => {},
      editReply: async (p) => { btnReply = p; } }, ctx);
    return btnReply;
  };
  const lit = (p) => p.components.flat()
    .filter(b => b.label.startsWith('✓')).map(b => b.label);
  let card = await tap('quest:goal:study:u1');
  assert.equal(card.files[0].name, 'quest-options.png', 'stays open');
  assert.deepEqual(lit(card), ['✓ Study']);
  assert.equal(card.components.flat()[0].disabled, false, 'start ready');
  card = await tap('quest:goal:chess:u1');
  assert.equal(card.files[0].name, 'quest-options.png', 'still open');
  assert.deepEqual(lit(card), ['✓ Study', '✓ Chess']);
  card = await tap('quest:goal:study:u1'); // toggle off
  assert.deepEqual(lit(card), ['✓ Chess']);
  card = await tap('quest:goal:study:u1'); // and back on
  assert.deepEqual(lit(card), ['✓ Study', '✓ Chess']);
  assert.equal(db.users.u1.game.goal, null, 'nothing active before Start');
  // Start quest: quest arrives immediately, same message edits
  // into today's quest card, buttons cleared.
  card = await tap('quest:start:u1');
  assert.equal(card.files[0].name, 'quest-card.png');
  assert.ok(card.files[0].attachment.length > 1000, 'quest card image');
  assert.deepEqual(card.components, [], 'no options button on quest card');
  assert.deepEqual(db.users.u1.game.goals, ['study', 'chess']);
  const todayItems = db.users.u1.game.quests[0].items.map(i => i.text);
  // /quest after setup: today's quest list, not options.
  reply = null;
  await game.onCommand(interaction, ctx);
  assert.equal(reply.files[0].name, 'quest-card.png');
  assert.equal(reply.content, '<@u1>');
  // Changing goals is /quest-list: both picks ticked, card stays
  // open on every tap, today's quest never changes.
  reply = null;
  await game.onCommand({ ...interaction, commandName: 'quest-list' }, ctx);
  assert.equal(reply.files[0].name, 'quest-options.png');
  const flat = reply.components.flat();
  assert.equal(flat[0].customId, 'quest:today:u1');
  assert.deepEqual(lit(reply), ['✓ Study', '✓ Chess']);
  assert.equal(flat.length, 17, 'today button + 16 goals');
  assert.equal(reply.embeds[0].data.image.url, 'attachment://quest-options.png');
  card = await tap('quest:goal:coding:u1');
  assert.equal(card.files[0].name, 'quest-options.png', 'stays open');
  assert.deepEqual(lit(card), ['✓ Study', '✓ Chess', '✓ Coding']);
  assert.equal(card.embeds[0].data.image.url, 'attachment://quest-options.png');
  assert.deepEqual(db.users.u1.game.goals, ['study', 'chess'],
    'active set unchanged today');
  assert.deepEqual(db.users.u1.game.nextGoals,
    ['study', 'chess', 'coding']);
  assert.deepEqual(db.users.u1.game.quests[0].items.map(i => i.text),
    todayItems, "today's quest untouched");
  card = await tap('quest:goal:coding:u1'); // undo: pending cleared
  assert.deepEqual(lit(card), ['✓ Study', '✓ Chess']);
  assert.equal(db.users.u1.game.nextGoals, null);
  // Today's quest button shows the quest card again.
  card = await tap('quest:today:u1');
  assert.equal(card.files[0].name, 'quest-card.png');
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
  assert.equal(denied.embeds[0].title, 'admin only');
  assert.notEqual(denied.files?.[0]?.name, 'quest-card.png',
    'no quest card for non-admin');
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
