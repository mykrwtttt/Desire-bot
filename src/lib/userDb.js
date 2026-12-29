// Per-user short memory (da, 2026-12-29): har member ki alag file
// data/users/<id>-<username>.json, par sirf short memory — naam,
// class, goal, problem, memory (short AI summary). Full messages save ni hote;
// context ke liye Brew API se last thode messages hi check karega.
// Files host pe rehti hain; bootstrap tarball extract data/ ko
// delete ni karta (repo me data/users hai hi ni), isliye restart
// pe data bacha rehta hai. Writes atomic (tmp+rename), debounced.
import { readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { writeFile, rename, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const DIR = process.env.USERS_DIR || 'data/users';
const cache = new Map(); // id -> record
const timers = new Map();
const safe = (s) => String(s || 'user').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 32) || 'user';
const fileFor = (r) => join(DIR, `${r.id}-${safe(r.username)}.json`);

// Memory cleanup (da, 2026-12-29): sirf durable cheezein rakho —
// class, goal, problem, pasand, aadat. Roz ki mood/emoji/chhoti
// baat faltu hai: "shaam ko 😭 bhejke chala gaya" type line 4 din
// baad bekaar. Memory likhte/load karte time aisi line khud saaf.
const EPHEMERAL = /(emoji|sticker|gif bheja|mood (kharab|off|low|theek ni)|ro raha|rona|uddas tha|bore ho raha|thaka hua tha|chup(chaap)? (chala|gaya|baitha)|aaj (aaya|bola|kiya)|kal (aaya|bola|kiya)|parso|shaam ko aaya|raat ko aaya|hi bola|hello bola|bye bola|online aaya|offline|last seen)/i;
export function cleanMemory(text) {
  const s = String(text || '').replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ');
  const keep = s.split(/(?<=[.!?])\s+|\n+/)
    .map((x) => x.trim()).filter((x) => x.length > 8 && !EPHEMERAL.test(x));
  return keep.join(' ').replace(/\s+/g, ' ').trim().slice(0, 400);
}

// Purani file (recent messages wali) ko short memory me badlo.
function slim(r) {
  return {
    id: r.id, username: r.username, displayName: r.displayName ?? null,
    class: r.class ?? null, goal: r.goal ?? null, problem: r.problem ?? null,
    memory: cleanMemory(typeof r.memory === 'string' ? r.memory
      : (r.notes || []).map((n) => (typeof n === 'string' ? n : n.text))
        .filter(Boolean).join('. ')),
    aloneCount: r.aloneCount || 0, messageCount: r.messageCount || 0,
    joinedAt: r.joinedAt ?? null, lastSeenAt: r.lastSeenAt ?? null,
  };
}

function loadAll() {
  try {
    mkdirSync(DIR, { recursive: true });
    for (const f of readdirSync(DIR)) {
      if (!f.endsWith('.json')) continue;
      try {
        const r = JSON.parse(readFileSync(join(DIR, f), 'utf8'));
        if (r?.id) cache.set(r.id, slim(r));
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
    r = slim({ id: user.id, username: user.username,
      displayName: member?.displayName ?? null,
      joinedAt: member?.joinedAt?.toISOString() ?? null, lastSeenAt: now });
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
  // Sirf #intro se short memory uthao (Name/Class/Goal/Problem).
  // Message ka text save ni hota.
  if (m.channel?.name === 'intro') {
    const t = m.content || '';
    const goal = t.match(/goal\s*[:\-]\s*(.+)/i)?.[1]?.trim();
    const problem = t.match(/(?:current\s*)?problem\s*[:\-]\s*(.+)/i)?.[1]?.trim();
    const cls = t.match(/class\s*[:\-]?\s*(\d{1,2})/i)?.[1]
      || t.match(/\b(\d{1,2})(?:st|nd|rd|th)\s*(?:class|grade)?\b/i)?.[1];
    if (goal) r.goal = goal.slice(0, 120);
    if (problem) r.problem = problem.slice(0, 120);
    if (cls) r.class = cls;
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
    class: r.class, goal: r.goal, aloneCount: r.aloneCount,
    messageCount: r.messageCount, lastSeenAt: r.lastSeenAt }));
}

export function updateUser(id, patch) {
  const r = getUser(id);
  if (!r) return null;
  if (typeof patch.class === 'string' || typeof patch.class === 'number')
    r.class = String(patch.class).slice(0, 20);
  if (typeof patch.goal === 'string') r.goal = patch.goal.slice(0, 120);
  if (typeof patch.problem === 'string') r.problem = patch.problem.slice(0, 120);
  // memory: short AI-generated summary, Brew background me update
  // karta hai reply ke baad — reply slow ni hota.
  if (typeof patch.memory === 'string') r.memory = cleanMemory(patch.memory);
  if (typeof patch.note === 'string' && patch.note.trim()) {
    const note = cleanMemory(patch.note);
    if (note && !r.memory.includes(note))
      r.memory = cleanMemory((r.memory ? r.memory + ' ' : '') + note);
  }
  persist(r);
  return r;
}
