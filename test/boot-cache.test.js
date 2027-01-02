// Saved boot state (da, 2026-12-31): restart must not re-check
// everything, but caching must cause NO issues — nothing earned
// breaks or is lost, and any change in either direction updates.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  getBootCache, hashValue, isFresh, commandsCacheHit,
  structureFingerprint, membersNeedFetch, planThreadScan,
  storeThreadScan, pruneThreadScans, threadScanTotals,
  countThreadHelp, mergeStreakNewDates, BOOT_CACHE_TTL_MS,
} from '../src/lib/bootCache.js';
import { syncRankRoleFor } from '../src/lib/autorole.js';
import { setupGuild } from '../src/modules/bootsetup.js';
import { ROLES } from '../src/lib/structure.js';
import { createLogger, formatStartupPanel } from '../src/lib/logger.js';

const NOW = Date.parse('2026-12-31T21:00:00+05:30');

test('cache is additive: member data untouched, corrupt cache replaced', () => {
  const db = { users: { '1': { xp: 500, progressStreak: { count: 3 } } },
    tickets: { t: { open: true } }, bootCache: 'corrupt' };
  const cache = getBootCache(db);
  assert.deepEqual(cache, {});
  assert.equal(db.users['1'].xp, 500);
  assert.equal(db.users['1'].progressStreak.count, 3);
  assert.equal(db.tickets.t.open, true);
});

test('commands hash gate: unchanged skips, any doubt registers', () => {
  const hash = hashValue([{ name: 'profile', description: 'x' }]);
  // Key order never changes the hash; content always does.
  assert.equal(hash, hashValue([{ description: 'x', name: 'profile' }]));
  assert.notEqual(hash, hashValue([{ name: 'profile', description: 'y' }]));
  const cache = { commands: { hash, guildId: 'g1', at: NOW - 1000 } };
  assert.equal(commandsCacheHit(cache, hash, 'g1', NOW), true);
  assert.equal(commandsCacheHit(cache, 'other', 'g1', NOW), false);
  assert.equal(commandsCacheHit(cache, hash, 'g2', NOW), false);
  assert.equal(commandsCacheHit({}, hash, 'g1', NOW), false);
  assert.equal(commandsCacheHit({ commands: 'junk' }, hash, 'g1', NOW), false);
  // Expired or future-dated cache = full check again.
  assert.equal(commandsCacheHit(
    { commands: { hash, guildId: 'g1', at: NOW - BOOT_CACHE_TTL_MS } },
    hash, 'g1', NOW), false);
  assert.equal(commandsCacheHit(
    { commands: { hash, guildId: 'g1', at: NOW + 86_400_000 } },
    hash, 'g1', NOW), false);
  assert.equal(isFresh(NOW - 1000, NOW), true);
  assert.equal(isFresh('soon', NOW), false);
});

const fakeGuild = (channels, roles) => ({
  channels: { cache: new Map(channels.map(c => [c.id, c])) },
  roles: { cache: new Map(roles.map(r => [r.id, r])) },
});
test('structure fingerprint: delete/rename/permission change all differ', () => {
  const chans = [{ id: '1', name: 'chat', type: 0, parentId: '9' }];
  const roles = [{ id: '2', name: 'rank E', position: 1,
    permissions: { bitfield: 0n } }];
  const base = structureFingerprint(fakeGuild(chans, roles));
  assert.ok(base);
  assert.equal(base, structureFingerprint(fakeGuild(chans, roles)));
  assert.notEqual(base, structureFingerprint(fakeGuild([], roles)) ?? 'x');
  assert.notEqual(base, structureFingerprint(fakeGuild(
    [{ ...chans[0], name: 'renamed' }], roles)));
  assert.notEqual(base, structureFingerprint(fakeGuild(chans,
    [{ ...roles[0], permissions: { bitfield: 8n } }])));
  // Threads/tickets churn in normal use: no invalidation.
  assert.equal(base, structureFingerprint(fakeGuild(
    [...chans, { id: '7', name: 'a post', type: 11, parentId: '9' },
     { id: '8', name: 'ticket-abc', type: 0, parentId: '9' }], roles)));
  assert.equal(structureFingerprint(fakeGuild([], [])), null);
  assert.equal(structureFingerprint(null), null);
});

test('members fetch only when cache provably short or count unknown', () => {
  const g = (size, memberCount) => ({
    memberCount, members: { cache: new Map(
      Array.from({ length: size }, (_, i) => [String(i), {}])) } });
  assert.equal(membersNeedFetch(g(26, 26)), false);
  assert.equal(membersNeedFetch(g(30, 26)), false);
  assert.equal(membersNeedFetch(g(3, 26)), true);
  assert.equal(membersNeedFetch(g(26, undefined)), true);
  assert.equal(membersNeedFetch(null), true);
});

const thread = (id, lastMessageId, forum = 'help', ownerId = '100') =>
  ({ id, lastMessageId, forum, ownerId });
test('thread scan: unchanged reused, changed/new/corrupt recounted', () => {
  const cache = {};
  storeThreadScan(cache, thread('10', '500'), { '200': 2 }, '999');
  storeThreadScan(cache, thread('11', '600', 'resources', '300'), {}, '999');
  // Same threads, same last messages: nothing to fetch.
  let plan = planThreadScan(cache,
    [thread('10', '500'), thread('11', '600', 'resources', '300')]);
  assert.equal(plan.reuse.length, 2);
  assert.equal(plan.fetch.length, 0);
  // A new message in one thread recounts only that thread.
  plan = planThreadScan(cache,
    [thread('10', '501'), thread('11', '600', 'resources', '300')]);
  assert.deepEqual(plan.fetch.map(t => t.id), ['10']);
  // New thread, corrupt entry and forced full all fetch.
  cache.threadScans['12'] = { junk: true };
  plan = planThreadScan(cache, [thread('12', '700'), thread('13', '800')]);
  assert.equal(plan.fetch.length, 2);
  plan = planThreadScan(cache, [thread('10', '500')], { full: true });
  assert.equal(plan.fetch.length, 1);
  // Totals: help replies + resources owner, helper per forum.
  const totals = threadScanTotals(cache);
  assert.deepEqual(totals.supporter['200'], { help: 2, learn: 0 });
  assert.deepEqual(totals.supporter['300'], { help: 0, learn: 1 });
  assert.deepEqual(totals.helper['200'], { help: 2 });
  // Recount after messages were deleted: scan total moves DOWN.
  storeThreadScan(cache, thread('10', '501'), { '200': 1 }, '999');
  assert.equal(threadScanTotals(cache).supporter['200'].help, 1);
  // Full-scan prune drops unlisted threads of scanned forums only.
  pruneThreadScans(cache, ['help'], new Set());
  assert.equal(cache.threadScans['10'], undefined);
  assert.ok(cache.threadScans['11']);
});

test('countThreadHelp keeps the old rule: meaningful, non-owner, cap 3', () => {
  const msg = (id, content = 'a helpful long reply here') =>
    ({ author: { id, bot: false }, content });
  const counts = countThreadHelp(
    [msg('200'), msg('200'), msg('200'), msg('200'), msg('100'),
     { author: { id: '201', bot: true }, content: 'bot words here ok' },
     msg('202', 'hi')],
    '100', (c) => c.split(' ').length >= 4);
  assert.deepEqual(counts, { '200': 3 });
});

test('incremental streak: extends, rescue gaps continue, best kept', () => {
  const rec = { progressStreak: { count: 3, lastDate: '2026-12-30', best: 3 } };
  // One new photo today extends the stored run, not recounts to 1.
  let r = mergeStreakNewDates(rec, ['2026-12-31'], '2026-12-31');
  assert.deepEqual(r.streak, { count: 4, lastDate: '2026-12-31', best: 4 });
  // Same date again: no change, no double count.
  r = mergeStreakNewDates(rec, ['2026-12-31'], '2026-12-31');
  assert.equal(r.changed, false);
  // Gap inside the rescue week: run continues, best stays.
  const rec2 = { progressStreak: { count: 1, lastDate: '2026-12-28', best: 3 } };
  r = mergeStreakNewDates(rec2, ['2026-12-31'], '2026-12-31');
  assert.deepEqual(r.streak, { count: 2, lastDate: '2026-12-31', best: 3 });
  // Gap past the rescue week: run resets to 1, best stays.
  const rec4 = { progressStreak: { count: 1, lastDate: '2026-12-28', best: 3 } };
  r = mergeStreakNewDates(rec4, ['2027-01-06'], '2027-01-06');
  assert.deepEqual(r.streak, { count: 1, lastDate: '2027-01-06', best: 3 });
  // Several offline days in a row build the run day by day.
  const rec3 = { progressStreak: { count: 1, lastDate: '2026-12-28', best: 1 } };
  r = mergeStreakNewDates(rec3,
    ['2026-12-29', '2026-12-30', '2026-12-31'], '2026-12-31');
  assert.equal(r.streak.count, 4);
});

function fakeMember(xpRoles, nickname) {
  const roleObjs = ['E', 'D', 'C', 'B', 'A', 'S', 'SS'].map((r, i) =>
    ({ id: `role-${r}`, name: `rank ${r}`, position: i }));
  const held = new Set(xpRoles.map(r => `role-${r}`));
  const calls = [];
  const member = {
    id: '42', user: { id: '42', bot: false, tag: 'member#1' },
    displayName: nickname.replace(/ \[[^\]]+ Rank\]$/, ''),
    nickname, calls,
    guild: { ownerId: '1',
      roles: { cache: new Map(roleObjs.map(r => [r.id, r])) } },
    roles: {
      cache: { has: (id) => held.has(id) },
      add: async (role) => { calls.push(`add ${role.name}`); held.add(role.id); },
      remove: async (role) => { calls.push(`remove ${role.name}`); held.delete(role.id); },
    },
    setNickname: async (nick) => { calls.push(`nick ${nick}`); member.nickname = nick; },
    held: () => [...held],
  };
  return member;
}

test('XP decreased since last boot: rank role and nickname update DOWN', async () => {
  // Member held rank D at 2,000 XP; XP is now 0 (admin set/reset).
  const member = fakeMember(['D'], 'member [D Rank]');
  const res = await syncRankRoleFor(member, 0);
  assert.equal(res.rank, 'E');
  assert.deepEqual(member.held(), ['role-E']);
  assert.equal(member.nickname, 'member [E Rank]');
  assert.ok(member.calls.includes('remove rank D'));
  // Unchanged member: comparison only, zero API calls.
  member.calls.length = 0;
  const again = await syncRankRoleFor(member, 0);
  assert.equal(again.changed, false);
  assert.deepEqual(member.calls, []);
  // XP back up: updates up again, never frozen either way.
  const up = await syncRankRoleFor(member, 2000);
  assert.equal(up.rank, 'D');
  assert.deepEqual(member.held(), ['role-D']);
  assert.equal(member.nickname, 'member [D Rank]');
});

test('clean panel: saved-data line only when cache was used, failure keeps logs', () => {
  assert.ok(!formatStartupPanel().includes('Saved data'));
  assert.ok(formatStartupPanel({ savedData: true })
    .includes('✓ Saved data loaded. Only new changes were checked.'));
  const out = [], err = [];
  const logger = createLogger({
    stream: { write: (s) => out.push(s) },
    errorStream: { write: (s) => err.push(s) }, env: {} });
  logger.savedDataUsed();
  for (const step of ['online', 'commands', 'health', 'setup', 'ownerApi'])
    logger.startupStep(step, true);
  assert.ok(out.join('').includes('Saved data loaded'));
  // A failed step still blocks the clear, cache or not.
  const out2 = [], err2 = [];
  const bad = createLogger({
    stream: { write: (s) => out2.push(s) },
    errorStream: { write: (s) => err2.push(s) }, env: {} });
  bad.savedDataUsed();
  for (const step of ['online', 'commands', 'health', 'setup', 'ownerApi'])
    bad.startupStep(step, step !== 'health');
  assert.ok(!out2.join('').includes('Desire bot has started'));
  assert.ok(err2.join('').includes('Bot could not start fully'));
});

test('bootsetup second boot: no re-fetch, no repeat log, rank still compares', async () => {
  const roles = ROLES.map((name, i) => ({ id: `r${i}`, name,
    position: i, permissions: { bitfield: 0n } }));
  const rankRole = (letter) => roles.find(r => r.name === `rank ${letter}`);
  const held = new Set([rankRole('D').id]);
  const calls = [];
  const member = {
    id: '42', user: { id: '42', bot: false, tag: 'member#1' },
    displayName: 'member', nickname: 'member [D Rank]',
    guild: null,
    roles: { cache: { has: (id) => held.has(id) },
      add: async (r) => { calls.push(`add ${r.name}`); held.add(r.id); },
      remove: async (r) => { calls.push(`remove ${r.name}`); held.delete(r.id); } },
    setNickname: async (n) => { calls.push(`nick ${n}`); member.nickname = n; },
  };
  let logSends = 0, roleFetches = 0, channelFetches = 0;
  const logsChannel = { id: 'c-logs', name: 'bot-logs', type: 0,
    isTextBased: () => true,
    send: async () => { logSends++; return {}; } };
  const channelCache = new Map([[logsChannel.id, logsChannel]]);
  channelCache.find = (fn) => [...channelCache.values()].find(fn);
  const guild = {
    id: 'g1', name: 'Desire', ownerId: '1', memberCount: 1,
    roles: { cache: new Map(roles.map(r => [r.id, r])),
      fetch: async () => { roleFetches++; } },
    channels: { cache: channelCache,
      fetch: async () => { channelFetches++; } },
    members: { cache: new Map([[member.id, member]]),
      fetch: async () => { throw new Error('must not fetch members'); } },
  };
  member.guild = guild;
  const db = { users: { '42': { xp: 0 } } };
  const ctx = { getDb: () => db, save: () => {}, SEP: '---',
    embed: () => ({}) };
  // First boot after the update: full check fills the cache, and
  // the XP drop (D held, 0 XP) is corrected down.
  await setupGuild(guild, ctx);
  assert.equal(roleFetches, 1);
  assert.equal(channelFetches, 1);
  assert.equal(logSends, 1);
  assert.deepEqual([...held], [rankRole('E').id]);
  assert.equal(member.nickname, 'member [E Rank]');
  // Second boot, nothing changed: no fetches, no repeat setup
  // log, no role/nickname API calls.
  calls.length = 0;
  await setupGuild(guild, ctx);
  assert.equal(roleFetches, 1);
  assert.equal(channelFetches, 1);
  assert.equal(logSends, 1);
  assert.deepEqual(calls, []);
  // XP rises: the comparison catches it and updates up.
  db.users['42'].xp = 2000;
  await setupGuild(guild, ctx);
  assert.deepEqual([...held], [rankRole('D').id]);
  assert.equal(member.nickname, 'member [D Rank]');
});
