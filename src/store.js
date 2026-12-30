import { readFileSync, existsSync, renameSync, copyFileSync } from 'node:fs';
import { writeFile, rename, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { logger } from './lib/logger.js';
// Tiny JSON store. Fine for one small server; back up data/db.json.
// Writes are async + compact JSON, debounced 500ms with a 5s max-wait so
// sustained chat can never starve persistence, and tmp+rename keeps the
// file atomic (a crash mid-write leaves the old db intact).
const FILE = process.env.DATA_FILE || 'data/db.json';
const empty = () => ({ users: {}, sticky: {}, rules: {}, tickets: {}, warnings: {}, forums: {}, embeds: {}, guilds: {}, headerAssets: {}, greeted: [], bumpMsgs: [], promotion: { users: {} } });
let db = empty(), timer = null, dirtySince = 0, writing = false, redirty = false;
const loadFile = (f) => {
  const parsed = JSON.parse(readFileSync(f, 'utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) ||
      (parsed.users && typeof parsed.users !== 'object'))
    throw new Error('db shape invalid');
  return { ...empty(), ...parsed };
};
try {
  if (existsSync(FILE)) db = loadFile(FILE);
  // Daily feature removed: drop its saved state, keep everything else.
  delete db.lastDailyPost;
  db.promotion ??= { users: {} }; db.promotion.users ??= {};
  db.embeds ??= {}; db.guilds ??= {}; db.greeted ??= []; db.headerAssets ??= {};
  // One bad record must never wipe the whole DB: drop only the
  // broken records, keep everyone else.
  if (!db.users || typeof db.users !== 'object' || Array.isArray(db.users))
    db.users = {};
  for (const [id, rec] of Object.entries(db.users)) {
    if (!rec || typeof rec !== 'object' || Array.isArray(rec)) {
      delete db.users[id]; continue;
    }
    if (!Number.isFinite(rec.xp) || rec.xp < 0) rec.xp = 0;
    delete rec.lastDaily;
    // Prune fully-empty records (created by lookups): they only
    // slow the leaderboard and bloat the file.
    const g = rec.game || {};
    if (!rec.xp && !g.goals?.length && !g.goal && !(g.coins > 0) &&
        !rec.progressStreak?.count && !rec.bumps && !rec.firstCommandSeen &&
        !Object.keys(rec.warnings || {}).length)
      delete db.users[id];
  }
} catch (e) {
  // Corrupt main file: keep it aside for inspection and fall
  // back to the rolling backup instead of wiping every member's
  // XP/coins/quests by starting empty.
  logger.error('bot', 'db load failed, trying backup:', e.message);
  try { renameSync(FILE, FILE + '.corrupt-' + Date.now()); } catch {}
  try {
    db = loadFile(FILE + '.bak');
    logger.error('bot', 'db restored from backup');
  } catch {
    try { db = loadFile(FILE + '.tmp'); }
    catch { db = empty(); }
  }
}
export function getDb() { return db; }
export function user(id) { return db.users[id] ??= { xp: 0, lastXpAt: 0, streak: 0, helpMessages: 0, learnPosts: 0, supporterGranted: false }; }
async function flush() {
  timer = null; dirtySince = 0;
  if (writing) { redirty = true; return; }
  writing = true;
  try {
    await mkdir(dirname(FILE), { recursive: true });
    // Rolling backup of the last good file before replacing it.
    try { if (existsSync(FILE)) copyFileSync(FILE, FILE + '.bak'); } catch {}
    await writeFile(FILE + '.tmp', JSON.stringify(db));
    await rename(FILE + '.tmp', FILE);
  } catch (e) {
    logger.error('db-save-failed', 'db save failed', e.message);
    redirty = true; // retry on the next save tick, never drop it
  }
  writing = false;
  if (redirty) { redirty = false; save(); }
}
export function save() {
  const now = Date.now();
  if (!dirtySince) dirtySince = now;
  clearTimeout(timer);
  // Flush 500ms after the last change, but never later than 5s after the first.
  timer = setTimeout(flush, Math.max(0, Math.min(500, dirtySince + 2_000 - now)));
  timer.unref?.();
}
export const flushStore = flush;
