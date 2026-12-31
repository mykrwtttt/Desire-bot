import test from 'node:test';
import assert from 'node:assert/strict';
import { COMMANDS } from '../src/lib/commands.js';
import { COMMAND_ACCESS, PERM, canUseCommand } from '../src/lib/access.js';
import { MODULES } from '../src/modules/index.js';
import game from '../src/modules/game.js';
import { questCardPng, hunterCardPng } from '../src/lib/playerCard.js';
import { readFileSync, readdirSync } from 'node:fs';

const MEMBER_CMDS = ['quest', 'profile', 'leaderboard', 'streak', 'help', 'report'];
const STAFF_CMDS = ['warn', 'ban', 'timeout'];
const ADMIN_CMDS = ['xp', 'quest-change'];
const ALL_CMDS = [...MEMBER_CMDS, ...STAFF_CMDS, ...ADMIN_CMDS];
const REMOVED_CMDS = ['ping', 'stats', 'partner', 'supporter', 'translate',
  'quest-list', 'quest-test', 'coins', 'shop', 'guild', 'guilds',
  'purge', 'kick', 'slowmode', 'lock', 'unlock', 'embed', 'announce',
  'setlevel', 'level', 'warnings', 'untimeout', 'unban',
  'welcome-test', 'leave-test', 'partner-test', 'support-test', 'test'];

test('exactly 11 slash commands, merged subcommands, profile plain', () => {
  assert.deepEqual(COMMANDS.map(c => c.name), ALL_CMDS);
  assert.equal(COMMANDS.length, 11);
  for (const gone of REMOVED_CMDS)
    assert.equal(COMMANDS.find(c => c.name === gone), undefined, gone);
  const subs = (name) => (COMMANDS.find(c => c.name === name).options || [])
    .filter(o => o.type === 1).map(o => o.name);
  assert.deepEqual(subs('streak'), ['show', 'leaderboard']);
  assert.deepEqual(subs('warn'), ['give', 'show', 'clear']);
  assert.deepEqual(subs('ban'), ['ban', 'unban']);
  assert.deepEqual(subs('timeout'), ['set', 'remove']);
  assert.deepEqual(subs('xp'), ['add', 'remove', 'set', 'reset-all']);
  // /profile is plain: one optional user, no show/edit subcommands.
  const profile = COMMANDS.find(c => c.name === 'profile');
  assert.deepEqual(profile.options.map(o => [o.name, o.required]),
    [['user', false]]);
  // /quest-change takes just the target user.
  assert.deepEqual(
    COMMANDS.find(c => c.name === 'quest-change').options
      .map(o => [o.name, o.required]),
    [['user', true]]);
});

test('every slash command has access + a handler, and nothing extra', () => {
  const handled = MODULES.flatMap(m => m.commands || []);
  assert.deepEqual([...handled].sort(), [...ALL_CMDS].sort(),
    'handler coverage is exactly the 11 commands');
  assert.deepEqual(Object.keys(COMMAND_ACCESS).sort(),
    [...ALL_CMDS].sort(), 'access table is exactly the 11 commands');
  for (const c of COMMANDS) assert.ok(COMMAND_ACCESS[c.name], c.name);
  // Visibility permissions mirror the access tiers.
  const permOf = (n) => COMMANDS.find(c => c.name === n)
    .default_member_permissions;
  for (const n of MEMBER_CMDS) assert.equal(permOf(n), undefined, n);
  assert.equal(permOf('warn'), PERM.ModerateMembers);
  assert.equal(permOf('timeout'), PERM.ModerateMembers);
  assert.equal(permOf('ban'), PERM.BanMembers);
  assert.equal(permOf('xp'), PERM.Administrator);
  assert.equal(permOf('quest-change'), PERM.Administrator);
});

test('permission gates: member / mod / admin / owner', () => {
  const member = (bits = [], extra = {}) => ({
    id: 'u', permissions: { has: (b) => bits.includes(String(b)) }, ...extra });
  const gates = {
    isOwner: (m) => !!m?.owner,
    isStaff: (m) => !!m?.staff,
    hasAdminRole: (m) => !!m?.adminRole,
  };
  const plain = member();
  for (const n of MEMBER_CMDS)
    assert.equal(canUseCommand(n, plain, gates), true, `member ${n}`);
  for (const n of [...STAFF_CMDS, ...ADMIN_CMDS])
    assert.equal(canUseCommand(n, plain, gates), false, `member denied ${n}`);
  // Mod: staff role + the matching Discord permission. Warn/ban/
  // timeout yes; xp and quest-change stay admin-only.
  const mod = member([PERM.ModerateMembers, PERM.BanMembers], { staff: true });
  for (const n of STAFF_CMDS)
    assert.equal(canUseCommand(n, mod, gates), true, `mod ${n}`);
  for (const n of ADMIN_CMDS)
    assert.equal(canUseCommand(n, mod, gates), false, `mod denied ${n}`);
  // Staff without the matching permission, and permission without
  // staff, are both denied (the permission alone is not enough).
  assert.equal(canUseCommand('warn', member([], { staff: true }), gates), false);
  assert.equal(canUseCommand('ban',
    member([PERM.ModerateMembers], { staff: true }), gates), false,
    'ModerateMembers does not open /ban');
  assert.equal(canUseCommand('warn',
    member([PERM.ModerateMembers]), gates), false);
  assert.equal(canUseCommand('xp', member([PERM.ModerateMembers],
    { staff: true }), gates), false);
  // Administrator permission, admin role, and owner open everything.
  for (const who of [member([PERM.Administrator]),
      member([], { adminRole: true }), member([], { owner: true })])
    for (const n of ALL_CMDS)
      assert.equal(canUseCommand(n, who, gates), true, n);
  // Unknown/removed commands and no member never pass.
  for (const n of REMOVED_CMDS)
    assert.equal(canUseCommand(n, member([], { owner: true }), gates),
      false, `removed ${n}`);
  assert.equal(canUseCommand('quest', null, gates), false);
});

test('slash only: no prefix command handling anywhere', () => {
  const index = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(index, /prefix|startsWith\(['"]!['"]\)/i);
  for (const m of MODULES) {
    assert.equal(m.onPrefix, undefined, m.name);
    assert.equal(m.prefixCommands, undefined, m.name);
  }
  // Message routing only feeds proof/automod-style onMessage hooks;
  // commands enter through the chat-input interaction gate.
  assert.match(index, /isChatInputCommand/);
  assert.match(index, /accessFor\(command\)/);
});

test('boot never creates or deletes channels', () => {
  const boot = readFileSync(new URL('../src/modules/bootsetup.js', import.meta.url), 'utf8');
  // Channels are da-managed by hand (guild channel included, now
  // that guilds are gone): boot creates/deletes/renames none.
  assert.equal((boot.match(/channels\.create/g) || []).length, 0);
  assert.doesNotMatch(boot, /channels\.delete|setParent|setName/);
});

test('bot never creates roles anywhere in src', () => {
  // Roles are da-managed by hand (da, 2026-12-31): no roles.create
  // or equivalent in any source file; missing roles are only
  // reported at boot and their grants skipped.
  const srcDir = new URL('../src/', import.meta.url);
  const files = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const url = new URL(e.name + (e.isDirectory() ? '/' : ''), dir);
      if (e.isDirectory()) walk(url);
      else if (e.name.endsWith('.js')) files.push(url);
    }
  };
  walk(srcDir);
  assert.ok(files.length > 20);
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    assert.doesNotMatch(src, /roles\.create|createRole/, f.pathname);
  }
  const boot = readFileSync(new URL('../src/modules/bootsetup.js', import.meta.url), 'utf8');
  assert.match(boot, /missing role\(s\), not created/);
});

// --- Fake Discord helpers (adapted from the old quest-picker test) ---
function fakeGuild(id, roleDefs) {
  const roles = new Map(roleDefs.map(([rid, name]) => [rid, { id: rid, name }]));
  roles.find = (fn) => [...roles.values()].find(fn);
  return { id, ownerId: 'owner', roles: { cache: roles },
    members: { cache: new Map(), fetch: async () => null },
    fetchOnboarding: async () => { throw new Error('no onboarding'); } };
}
function fakeMember(guild, uid, roleIds, extra = {}) {
  const cache = new Map(roleIds.map(r => [r, guild.roles.cache.get(r)]));
  const m = { id: uid, guild, displayName: `mem${uid}`, nickname: null,
    user: { id: uid, username: `mem${uid}`, tag: `mem${uid}#1`, bot: false },
    flags: { bitfield: 2 }, // CompletedOnboarding
    permissions: { has: () => false },
    roles: { cache,
      add: async (ids) => { for (const i of [].concat(ids))
        cache.set(i, guild.roles.cache.get(i)); },
      remove: async (ids) => { for (const i of [].concat(ids))
        cache.delete(i); } },
    ...extra };
  guild.members.cache.set(uid, m);
  return m;
}
const roleIdsOf = (m) => [...m.roles.cache.keys()].sort();
function fakeCtx(db, extra = {}) {
  return {
    getDb: () => db, save: () => {},
    user: (id) => (db.users[id] ??= { xp: 0 }),
    embed: (title, description, opts = {}) => ({ title, description, ...opts }),
    buttons: (...rows) => rows,
    channelOf: () => null, channelId: () => '', log: async () => {},
    SEP: '━'.repeat(12), chanMention: (g, k) => `<#${k.length}23>`,
    client: { users: { cache: new Map() } },
    ...extra,
  };
}
const GOAL_ROLES = [['r-study', 'Study'], ['r-coding', 'Coding'],
  ['r-business', 'Business'], ['r-member', 'member']];

test('da flow: onboarding roles lock goals, /quest card, self-change reverts', async () => {
  const db = { users: { u1: { xp: 0 } } };
  const ctx = fakeCtx(db);
  const guild = fakeGuild('g-audit-flow', GOAL_ROLES);
  const member = fakeMember(guild, 'u1', ['r-study', 'r-coding', 'r-member']);
  let reply = null, deferred = false;
  const questIx = () => ({ commandName: 'quest',
    user: member.user, member, guild,
    deferReply: async () => { deferred = true; },
    editReply: async (p) => { reply = p; } });
  await game.onCommand(questIx(), ctx);
  assert.equal(deferred, true, 'instant ack first');
  assert.equal(reply.files[0].name, 'quest-card.png');
  assert.ok(reply.files[0].attachment.length > 1000, 'quest card image');
  assert.equal(reply.content, '<@u1>');
  assert.deepEqual(db.users.u1.game.lockedGoals, ['study', 'coding'],
    'goals locked from onboarding roles');
  // da final quest embed: tasks, divider, +XP how-it-works line.
  assert.doesNotMatch(reply.embeds[0].data.description, /Locked goals/);
  assert.match(reply.embeds[0].data.description, /^1\. /);
  assert.match(reply.embeds[0].data.description, /━+\n\n\*\*\+50 XP\*\* — do each task, then post one proof photo for each photo task in <#\d+>\. If the photo matches the task, it ticks and you get XP\. Help and focus tasks tick by themselves\. Finish every task for the bonus\.$/);
  const todayItems = db.users.u1.game.quests[0].items.map(i => i.text);
  assert.equal(todayItems.length, 4, '2 goals = 4 tasks');
  assert.equal(db.users.u1.game.quests[0].xp, 50);
  assert.equal('coins' in db.users.u1.game.quests[0], false, 'XP only');
  // /quest again: same list all day, no picker.
  reply = null;
  await game.onCommand(questIx(), ctx);
  assert.equal(reply.files[0].name, 'quest-card.png');
  assert.deepEqual(db.users.u1.game.quests[0].items.map(i => i.text),
    todayItems);
  assert.equal(reply.components, undefined, 'no goal picker buttons');
  // Member re-picks onboarding answers (drops Study):
  // the GuildMemberUpdate listener reverts to the locked set.
  const handlers = {};
  game.register(fakeCtx(db, { config: { guildId: guild.id },
    isEnabled: () => true,
    client: { on: (ev, fn) => { handlers[ev] = fn; },
      once: () => {}, users: { cache: new Map() } } }));
  const oldM = { ...member,
    roles: { cache: new Map(member.roles.cache) } };
  member.roles.cache.delete('r-study');
  member.roles.cache.set('r-coding', guild.roles.cache.get('r-coding'));
  await handlers.guildMemberUpdate(oldM, member);
  assert.deepEqual(roleIdsOf(member), ['r-coding', 'r-member', 'r-study'],
    'self-change reverted to locked goal roles');
  assert.deepEqual(db.users.u1.game.lockedGoals, ['study', 'coding'],
    'lock itself never moved');
  // No goals anywhere: clear message, no quest is created.
  db.users.u2 = { xp: 0 };
  const newbie = fakeMember(guild, 'u2', ['r-member']);
  reply = null;
  await game.onCommand({ commandName: 'quest', user: newbie.user,
    member: newbie, guild, deferReply: async () => {},
    editReply: async (p) => { reply = p; } }, ctx);
  assert.match(reply.embeds[0].description, /goals are not set yet/);
  assert.match(reply.embeds[0].description, /ask staff/);
  assert.equal(db.users.u2.game?.quests?.length || 0, 0, 'no quest created');
  // Stale cards from removed systems answer clearly, change nothing.
  for (const customId of ['quest:goal:study:u1', 'quest:start:u1',
      'shop:buy:bio:u1', 'guild:join:night-owls:u1']) {
    let out = null;
    assert.equal(await game.onButton({ customId, user: member.user,
      member, guild, reply: async (p) => { out = p; } }, ctx), true);
    assert.match(out.embeds[0].description, /old card/);
    assert.match(out.embeds[0].description, /\/quest/);
  }
  assert.deepEqual(db.users.u1.game.lockedGoals, ['study', 'coding']);
});

test('/quest-change: admin only, picker, role sync, today rebuild/keep', async () => {
  const db = { users: { u1: { xp: 0 }, u2: { xp: 0 } } };
  const gates = { isOwner: (m) => !!m?.owner,
    isStaff: (m) => !!m?.staff, hasAdminRole: (m) => !!m?.adminRole };
  const ctx = fakeCtx(db,
    { canUse: (cmd, m) => canUseCommand(cmd, m, gates) });
  const guild = fakeGuild('g-audit-qc', GOAL_ROLES);
  const member = fakeMember(guild, 'u1', ['r-study', 'r-member']);
  const started = fakeMember(guild, 'u2', ['r-study', 'r-member']);
  const admin = fakeMember(guild, 'a1', [], { adminRole: true });
  const mod = fakeMember(guild, 'm1', [], { staff: true,
    permissions: { has: (b) => [PERM.ModerateMembers, PERM.BanMembers]
      .includes(String(b)) } });
  // Lock both members to Study via /quest; u2 starts today's quest.
  for (const m of [member, started])
    await game.onCommand({ commandName: 'quest', user: m.user,
      member: m, guild, deferReply: async () => {},
      editReply: async () => {} }, ctx);
  db.users.u2.game.quests[0].items[0].done = true;
  const u2Items = db.users.u2.game.quests[0].items.map(i => i.text);
  const openPicker = async (invoker, target) => {
    let out = null, deferOpts = null;
    await game.onCommand({ commandName: 'quest-change',
      user: invoker.user, member: invoker, guild,
      options: { getUser: () => target.user },
      deferReply: async (o) => { deferOpts = o; },
      editReply: async (p) => { out = p; } }, ctx);
    return { out, deferOpts };
  };
  // Member and mod are denied; nothing changes.
  for (const invoker of [member, mod]) {
    const { out } = await openPicker(invoker, member);
    assert.equal(out.embeds[0].title, 'admin only');
    assert.equal(out.components, undefined);
  }
  assert.deepEqual(db.users.u1.game.lockedGoals, ['study']);
  // Admin opens the picker: ephemeral, current goals preselected.
  const { out: picker, deferOpts } = await openPicker(admin, member);
  assert.equal(deferOpts.flags, 64, 'ephemeral');
  assert.match(picker.embeds[0].description, /Current: \*\*Study\*\*/);
  const select = picker.components[0].components[0];
  assert.match(select.data.custom_id, /^questchange:select:a1:u1:\d+$/);
  assert.equal(select.options.length, 8, 'all 8 goals pickable by staff');
  assert.deepEqual(select.options.filter(o => o.data.default)
    .map(o => o.data.value), ['study']);
  // Another staff member cannot drive someone else's picker.
  let out = null;
  await game.onButton({ customId: select.data.custom_id,
    values: ['coding'], user: mod.user, member: mod, guild,
    reply: async (p) => { out = p; } }, ctx);
  assert.match(out.embeds[0].description, /another staff member/);
  assert.deepEqual(db.users.u1.game.lockedGoals, ['study']);
  // Select Business + Coding, then confirm: lock + roles sync,
  // untouched today quest rebuilds from the new goals.
  out = null;
  await game.onButton({ customId: select.data.custom_id,
    values: ['business', 'coding'], user: admin.user, member: admin, guild,
    deferUpdate: async () => {}, editReply: async (p) => { out = p; } }, ctx);
  assert.match(out.embeds[0].description, /Business · Coding/);
  const confirm = out.components[0].components[0];
  assert.match(confirm.data.custom_id,
    /^questchange:confirm:a1:u1:\d+:business,coding$/);
  out = null;
  await game.onButton({ customId: confirm.data.custom_id,
    user: admin.user, member: admin, guild,
    deferUpdate: async () => {}, editReply: async (p) => { out = p; } }, ctx);
  assert.match(out.embeds[0].description, /locked goals are now \*\*Business · Coding\*\*/);
  assert.deepEqual(db.users.u1.game.lockedGoals, ['business', 'coding']);
  assert.deepEqual(db.users.u1.game.goals, ['business', 'coding'],
    'mirror stays in sync');
  assert.deepEqual(roleIdsOf(member), ['r-business', 'r-coding', 'r-member'],
    'goal roles synced: Study removed, Business + Coding added');
  assert.deepEqual(db.users.u1.game.quests[0].goals, ['business', 'coding'],
    "today's untouched quest rebuilt");
  // Started quest: lock + roles change, today stays, tomorrow new.
  const { out: picker2 } = await openPicker(admin, started);
  const select2 = picker2.components[0].components[0];
  out = null;
  await game.onButton({ customId: select2.data.custom_id,
    values: ['coding'], user: admin.user, member: admin, guild,
    deferUpdate: async () => {}, editReply: async (p) => { out = p; } }, ctx);
  const confirm2 = out.components[0].components[0];
  out = null;
  await game.onButton({ customId: confirm2.data.custom_id,
    user: admin.user, member: admin, guild,
    deferUpdate: async () => {}, editReply: async (p) => { out = p; } }, ctx);
  assert.match(out.embeds[0].description, /already started/);
  assert.deepEqual(db.users.u2.game.lockedGoals, ['coding']);
  assert.deepEqual(roleIdsOf(started), ['r-coding', 'r-member']);
  assert.deepEqual(db.users.u2.game.quests[0].items.map(i => i.text),
    u2Items, "started today quest untouched");
  assert.deepEqual(db.users.u2.game.quests[0].goals, ['study']);
});

test('cards render smooth template overlay PNGs', () => {
  assert.equal(hunterCardPng({ username: 'mykrwt', rank: 'E' })
    .subarray(1, 4).toString(), 'PNG');
  assert.equal(questCardPng({ username: 'mykrwt', quest: 'Post progress photo' })
    .subarray(1, 4).toString(), 'PNG');
});
