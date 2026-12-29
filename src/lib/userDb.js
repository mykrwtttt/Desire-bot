// Per-user database (da, 2026-12-29): har member ki alag file
// data/users/<id>-<username>.json taaki Brew ko poora context na
// padhna pade — jiska reply aaya, sirf usi ki file API se le lo.
// Files host pe rehti hain; bootstrap tarball extract data/ ko
// delete ni karta (repo me data/users hai hi ni), isliye restart
// pe data bacha rehta hai. Writes atomic (tmp+rename), debounced.
import { readFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs';
import { writeFile, rename, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const DIR = process.env.USERS_DIR || 'data/users';
const cache = new Map(); // id -> record
const timers = new Map();
const safe = (s) => String(s || 'user').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 32) || 'user';
const fileFor = (r) => join(DIR, `${r.id}-${safe(r.username)}.json`);

function loadAll() {
  try {
    mkdirSync(DIR, { recursive: true });
    for (const f of readdirSync(DIR)) {
      if (!f.endsWith('.json')) continue;
      try {
        const r = JSON.parse(readFileSync(join(DIR, f), 'utf8'));
        if (r?.id) cache.set(r.id, r);
      } catch { /* ek kharab file baaki na giraye */ }
    }
  } catch (e) { console.error('userDb load failed:', e.message); }
}
loadAll();

function persist(r) {
  clearTimeout(timers.get(r.id));
  timers.set(r.id, setTimeout(async () => {
    try {
      await mkdir(DIR, { recursive: true });
      const f = fileFor(r);
      await writeFile(f + '.tmp', JSON.stringify(r, null, 1));
      await rename(f + '.tmp', f);
    } catch (e) { console.error('userDb save failed:', e.message); }
  }, 800));
  timers.get(r.id).unref?.();
}

export function touchUser(user, member) {
  let r = cache.get(user.id);
  const now = new Date().toISOString();
  if (!r) {
    r = { id: user.id, username: user.username, displayName: member?.displayName ?? null,
      joinedAt: member?.joinedAt?.toISOString() ?? null, firstSeenAt: now,
      goal: null, problem: null, notes: [], aloneCount: 0, messageCount: 0,
      lastSeenAt: now, lastChannel: null, lastMessage: null, recent: [] };
    cache.set(user.id, r);
  }
  if (user.username) r.username = user.username;
  if (member?.displayName) r.displayName = member.displayName;
  if (!r.joinedAt && member?.joinedAt) r.joinedAt = member.joinedAt.toISOString();
  r.lastSeenAt = now;
  persist(r);
  return r;
}

export function recordMessage(m) {
  const r = touchUser(m.author, m.member);
  r.messageCount += 1;
  r.lastChannel = m.channel?.name ?? null;
  r.lastMessage = (m.content || '').slice(0, 300);
  r.recent.push({ at: m.createdAt.toISOString(), channel: r.lastChannel,
    text: (m.content || '').slice(0, 200) });
  if (r.recent.length > 15) r.recent = r.recent.slice(-15);
  // #intro se goal/problem uthao (Name/Goal/Current Problem format)
  if (r.lastChannel === 'intro') {
    const t = m.content || '';
    const goal = t.match(/goal\s*[:\-]\s*(.+)/i)?.[1]?.trim();
    const problem = t.match(/(?:current\s*)?problem\s*[:\-]\s*(.+)/i)?.[1]?.trim();
    if (goal) r.goal = goal.slice(0, 200);
    if (problem) r.problem = problem.slice(0, 200);
  }
  persist(r);
  return r;
}

export function markAlone(id) {
  const r = cache.get(id);
  if (r) { r.aloneCount += 1; persist(r); }
}

export function getUser(idOrName) {
  if (cache.has(idOrName)) return cache.get(idOrName);
  const q = String(idOrName || '').toLowerCase();
  for (const r of cache.values())
    if (r.username?.toLowerCase() === q || r.displayName?.toLowerCase() === q) return r;
  return null;
}

export function listUsers() {
  return [...cache.values()].map((r) => ({
    id: r.id, username: r.username, displayName: r.displayName,
    joinedAt: r.joinedAt, goal: r.goal, aloneCount: r.aloneCount,
    messageCount: r.messageCount, lastSeenAt: r.lastSeenAt }));
}

export function updateUser(id, patch) {
  const r = getUser(id);
  if (!r) return null;
  if (typeof patch.goal === 'string') r.goal = patch.goal.slice(0, 200);
  if (typeof patch.problem === 'string') r.problem = patch.problem.slice(0, 200);
  if (typeof patch.note === 'string' && patch.note.trim()) {
    r.notes.push({ at: new Date().toISOString(), text: patch.note.slice(0, 300) });
    if (r.notes.length > 30) r.notes = r.notes.slice(-30);
  }
  persist(r);
  return r;
}
