// Saved boot state (da, 2026-12-31): a restart must not re-check
// everything from scratch. Everything here is ADDITIVE — one new
// db.bootCache key; member XP/streaks/quests/warnings/tickets are
// never read, moved or reset by cache logic. The cache only ever
// skips the EXPENSIVE re-scan / re-register / re-post when a cheap
// comparison against current live state shows truly unchanged.
// Any doubt — missing, corrupt, expired or mismatched cache —
// means "do the full check", exactly like before this file existed.
// A value is never frozen: callers still compare current source
// values every boot, and any difference in either direction (XP up
// or down, role added or removed, count up or down) runs the update.
import { createHash } from 'node:crypto';
import { STREAK_EPOCH, STREAK_RESCUE_DAYS, migrateStreakEpoch, daysBetween } from './streak.js';

// Full re-check at least this often, so anything the cheap
// comparison cannot see (a message deleted mid-thread, commands
// removed by hand in Discord) is healed within a week.
export const BOOT_CACHE_TTL_MS = 7 * 86_400_000;

const isPlainObject = (v) =>
  !!v && typeof v === 'object' && !Array.isArray(v);

// The one additive cache section. A corrupt value is replaced with
// an empty cache (full checks follow); nothing else in db is touched.
export function getBootCache(db) {
  if (!isPlainObject(db.bootCache)) db.bootCache = {};
  return db.bootCache;
}

// Stable stringify: object key order never changes the hash.
export function stableStringify(value) {
  if (value === null || typeof value !== 'object')
    return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value))
    return `[${value.map(stableStringify).join(',')}]`;
  return `{${Object.keys(value).sort()
    .map(k => `${JSON.stringify(k)}:${stableStringify(value[k])}`)
    .join(',')}}`;
}
export const hashValue = (value) =>
  createHash('sha256').update(stableStringify(value)).digest('hex');

// A saved timestamp is only trusted when it is a real, recent,
// not-from-the-future time. Anything else = full check.
export function isFresh(ts, now = Date.now(), ttlMs = BOOT_CACHE_TTL_MS) {
  return Number.isFinite(ts) && ts > 0 && ts <= now + 5 * 60_000 &&
    now - ts < ttlMs;
}

// Slash commands: skip the Discord re-register only when the exact
// definitions hash, the guild and the saved time all still match.
export function commandsCacheHit(cache, hash, guildId, now = Date.now()) {
  const c = cache?.commands;
  return isPlainObject(c) && c.hash === hash && c.guildId === guildId &&
    isFresh(c.at, now);
}

// Fingerprint of the live server structure from the gateway cache:
// every channel/role id, name, position, permission bits and
// channel overwrites. A manual delete/rename/permission change
// while the bot was offline changes this, so boot falls back to
// the full fetch + deep check. Returns null on any doubt (empty
// or missing cache), which also means full check.
export function structureFingerprint(guild) {
  const channels = guild?.channels?.cache;
  const roles = guild?.roles?.cache;
  if (!channels?.size || !roles?.size) return null;
  // Threads and ticket channels come and go in normal use; they
  // are not server structure and must not invalidate the cache.
  const chan = [...channels.values()]
    .filter(c => ![11, 12].includes(c.type) &&
      !String(c.name || '').startsWith('ticket-'))
    .map(c => [
    c.id, c.name || '', c.type ?? '', c.parentId || '',
    c.rateLimitPerUser || 0,
    [...(c.permissionOverwrites?.cache?.values?.() || [])]
      .map(o => [o.id, o.type, String(o.allow?.bitfield ?? o.allow ?? ''),
        String(o.deny?.bitfield ?? o.deny ?? '')].join(':'))
      .sort().join(','),
    ].join('|')).sort();
  const role = [...roles.values()].map(r => [
    r.id, r.name || '', r.position ?? '',
    String(r.permissions?.bitfield ?? r.permissions ?? ''),
  ].join('|')).sort();
  return hashValue({ chan, role });
}

// Members: the gateway cache is used as-is only when it provably
// holds everyone (size >= the guild's own member count). Unknown
// count or a short cache = fetch, exactly like before.
export function membersNeedFetch(guild) {
  const count = guild?.memberCount;
  const cached = guild?.members?.cache?.size;
  if (!Number.isFinite(count) || count <= 0) return true;
  if (!Number.isFinite(cached)) return true;
  return cached < count;
}
export async function ensureMembers(guild) {
  if (guild && membersNeedFetch(guild))
    await guild.members.fetch().catch(() => {});
  return guild?.members?.cache;
}

// Snowflake ids compare by length, then lexicographically.
export function newerSnowflake(a, b) {
  const x = String(a || ''), y = String(b || '');
  if (!/^\d+$/.test(x)) return /^\d+$/.test(y) ? y : null;
  if (!/^\d+$/.test(y)) return x;
  if (x.length !== y.length) return x.length > y.length ? x : y;
  return x >= y ? x : y;
}

// --- Forum thread scans (supporter + helper counts) ---------------
// One saved entry per thread: who it counted, keyed by the
// thread's last message id. An unchanged last message means the
// thread's messages were not touched since the scan, so the saved
// contribution is reused and no message fetch happens. A changed
// thread is recounted in full (counts can move either way), a new
// thread is counted, and a corrupt entry is recounted. Totals are
// then merged into member records by the existing max-merge, so an
// earned count is never lowered by a re-scan.
const validCounts = (v) => isPlainObject(v) &&
  Object.entries(v).every(([id, n]) =>
    /^\d+$/.test(id) && Number.isFinite(n) && n >= 0 && n <= 3);
export function validThreadEntry(e) {
  return isPlainObject(e) && typeof e.forum === 'string' && !!e.forum &&
    (e.ownerId === null || /^\d+$/.test(String(e.ownerId || ''))) &&
    (e.lastMessageId === null || /^\d+$/.test(String(e.lastMessageId || ''))) &&
    validCounts(e.help);
}
export function threadScans(cache) {
  if (!isPlainObject(cache.threadScans)) cache.threadScans = {};
  return cache.threadScans;
}
// Split listed threads into reuse (saved, unchanged) vs fetch
// (new, changed, corrupt, or a forced full scan).
export function planThreadScan(cache, threads, { full = false } = {}) {
  const scans = threadScans(cache);
  const reuse = [], fetch = [];
  for (const th of threads || []) {
    const e = scans[th.id];
    if (!full && validThreadEntry(e) && e.forum === th.forum &&
        e.lastMessageId && th.lastMessageId &&
        e.lastMessageId === th.lastMessageId &&
        String(e.ownerId || '') === String(th.ownerId || ''))
      reuse.push(th);
    else fetch.push(th);
  }
  return { reuse, fetch };
}
export function storeThreadScan(cache, th, helpCounts, botId) {
  threadScans(cache)[th.id] = {
    forum: th.forum,
    ownerId: th.ownerId && th.ownerId !== botId ? th.ownerId : null,
    lastMessageId: th.lastMessageId || null,
    help: { ...helpCounts },
    at: Date.now(),
  };
}
// On a full scan, entries for the scanned forums that were not
// listed this time (deleted / archived beyond the fetch window)
// are dropped, matching the old full-scan behaviour exactly.
export function pruneThreadScans(cache, forums, seenIds) {
  const scans = threadScans(cache);
  for (const [id, e] of Object.entries(scans))
    if (forums.includes(e?.forum) && !seenIds.has(id)) delete scans[id];
}
// Totals from every saved thread entry: supporter help/learn and
// per-forum helper counts, same shapes the old scans produced.
export function threadScanTotals(cache) {
  const supporter = {}, helper = {};
  const bump = (bag, id, key) => {
    if (id) (bag[id] ??= {})[key] = (bag[id][key] || 0) + 1;
  };
  for (const e of Object.values(threadScans(cache))) {
    if (!validThreadEntry(e)) continue;
    for (const [id, n] of Object.entries(e.help))
      for (let i = 0; i < n; i++) {
        if (e.forum === 'help') bump(supporter, id, 'help');
        bump(helper, id, e.forum);
      }
    if (e.forum === 'resources' && e.ownerId)
      bump(supporter, e.ownerId, 'learn');
  }
  for (const c of Object.values(supporter)) { c.help ??= 0; c.learn ??= 0; }
  return { supporter, helper };
}
// Helpful replies in one thread: meaningful, not the thread owner,
// capped at 3 per person — the exact rule both old scans used.
export function countThreadHelp(messages, ownerId, isMeaningful) {
  const counts = {};
  for (const m of messages || []) {
    if (!m || m.author?.bot || m.webhookId || m.system) continue;
    if (m.author.id === ownerId) continue;
    if (!isMeaningful(m.content, { minWords: 4 })) continue;
    if ((counts[m.author.id] || 0) >= 3) continue;
    counts[m.author.id] = (counts[m.author.id] || 0) + 1;
  }
  return counts;
}

// --- Incremental streak merge -------------------------------------
// Only photo dates newer than the stored streak can change it.
// Extending from the stored record (instead of recounting history)
// keeps a long run intact when just today/yesterday is new, and a
// gap still resets the run to 1. Best is never lowered.
export function mergeStreakNewDates(rec, dates, today) {
  migrateStreakEpoch(rec, today);
  const prev = rec.progressStreak || { count: 0, lastDate: null, best: 0 };
  const fresh = [...new Set((dates || [])
    .filter(d => d && d >= STREAK_EPOCH && d <= today &&
      (!prev.lastDate || d > prev.lastDate)))].sort();
  if (!fresh.length) return { changed: false, streak: prev };
  let count = prev.count || 0, last = prev.lastDate;
  for (const d of fresh) {
    count = last && daysBetween(last, d) <= STREAK_RESCUE_DAYS ? count + 1 : 1;
    last = d;
  }
  rec.progressStreak = { count, lastDate: last,
    best: Math.max(prev.best || 0, count) };
  return { changed: true, streak: rec.progressStreak };
}

// Same-boot dedupe only (never persisted): e.g. bootsetup already
// synced every rank role this boot, so catch-up need not redo the
// identical comparison minutes later. If the first run did not
// happen, the second still does the full work.
const bootStepsDone = new Set();
export const markBootStepDone = (name) => bootStepsDone.add(name);
export const bootStepDone = (name) => bootStepsDone.has(name);
