import test from 'node:test';
import assert from 'node:assert/strict';
import { COMMANDS } from '../src/lib/commands.js';
import { COMMAND_ACCESS, PERM, canUseCommand } from '../src/lib/access.js';
import { MODULES } from '../src/modules/index.js';
import { hunterCardPng } from '../src/lib/playerCard.js';
import { readFileSync, readdirSync } from 'node:fs';

const MEMBER_CMDS = ['profile', 'leaderboard', 'streak', 'help', 'report'];
const STAFF_CMDS = ['warn', 'purge', 'ban', 'timeout'];
const ADMIN_CMDS = ['xp'];
const ALL_CMDS = [...MEMBER_CMDS, ...STAFF_CMDS, ...ADMIN_CMDS];
const REMOVED_CMDS = ['ping', 'stats', 'partner', 'supporter', 'translate',
  'quest', 'quest-change', 'quest-list', 'quest-test', 'coins', 'shop',
  'guild', 'guilds', 'kick', 'slowmode', 'lock', 'unlock', 'embed',
  'announce', 'setlevel', 'level', 'warnings', 'untimeout', 'unban',
  'welcome-test', 'leave-test', 'partner-test', 'support-test', 'test'];

test('exactly 10 slash commands, merged subcommands, profile plain', () => {
  assert.deepEqual(COMMANDS.map(c => c.name), ALL_CMDS);
  assert.equal(COMMANDS.length, 10);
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
});

test('every slash command has access + a handler, and nothing extra', () => {
  const handled = MODULES.flatMap(m => m.commands || []);
  assert.deepEqual([...handled].sort(), [...ALL_CMDS].sort(),
    'handler coverage is exactly the 10 commands');
  assert.deepEqual(Object.keys(COMMAND_ACCESS).sort(),
    [...ALL_CMDS].sort(), 'access table is exactly the 10 commands');
  for (const c of COMMANDS) assert.ok(COMMAND_ACCESS[c.name], c.name);
  // Visibility permissions mirror the access tiers.
  const permOf = (n) => COMMANDS.find(c => c.name === n)
    .default_member_permissions;
  for (const n of MEMBER_CMDS) assert.equal(permOf(n), undefined, n);
  assert.equal(permOf('warn'), PERM.ModerateMembers);
  assert.equal(permOf('timeout'), PERM.ModerateMembers);
  assert.equal(permOf('ban'), PERM.BanMembers);
  assert.equal(permOf('xp'), PERM.Administrator);
  assert.equal(permOf('purge'), PERM.ManageMessages);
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
  // Mod: staff role + the matching Discord permission. Warn/
  // purge/ban/timeout yes; xp stays admin-only.
  const mod = member([PERM.ModerateMembers, PERM.BanMembers,
    PERM.ManageMessages], { staff: true });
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
  assert.equal(canUseCommand('profile', null, gates), false);
});

test('slash only: no prefix command handling anywhere', () => {
  const index = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(index, /prefix|startsWith\(['"]!['"]\)/i);
  for (const m of MODULES) {
    assert.equal(m.onPrefix, undefined, m.name);
    assert.equal(m.prefixCommands, undefined, m.name);
  }
  // Message routing only feeds automod-style onMessage hooks;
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

test('cards render smooth template overlay PNGs', () => {
  assert.equal(hunterCardPng({ username: 'mykrwt', rank: 'E' })
    .subarray(1, 4).toString(), 'PNG');
});
