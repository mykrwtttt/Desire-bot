import { readFileSync, existsSync, renameSync } from 'node:fs';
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
try {
  if (existsSync(FILE)) db = { ...empty(), ...JSON.parse(readFileSync(FILE, 'utf8')) };
  // Daily feature removed: drop its saved state, keep everything else.
  delete db.lastDailyPost;
  db.promotion ??= { users: {} }; db.promotion.users ??= {};
  db.embeds ??= {}; db.guilds ??= {}; db.greeted ??= []; db.headerAssets ??= {};
  for (const rec of Object.values(db.users || {})) delete rec.lastDaily;
} catch (e) {
  logger.error('bot', 'db load failed, starting empty:', e.message);
  try { renameSync(FILE, FILE + '.corrupt-' + Date.now()); } catch {}
}
export function getDb() { return db; }
export function user(id) { return db.users[id] ??= { xp: 0, lastXpAt: 0, streak: 0, helpMessages: 0, learnPosts: 0, supporterGranted: false }; }
async function flush() {
  timer = null; dirtySince = 0;
  if (writing) { redirty = true; return; }
  writing = true;
  try {
    await mkdir(dirname(FILE), { recursive: true });
    await writeFile(FILE + '.tmp', JSON.stringify(db));
    await rename(FILE + '.tmp', FILE);
  } catch (e) { logger.error('db-save-failed', 'db save failed', e.message); }
  writing = false;
  if (redirty) { redirty = false; save(); }
}
export function save() {
  const now = Date.now();
  if (!dirtySince) dirtySince = now;
  clearTimeout(timer);
  // Flush 500ms after the last change, but never later than 5s after the first.
  timer = setTimeout(flush, Math.max(0, Math.min(500, dirtySince + 5_000 - now)));
  timer.unref?.();
}
export const flushStore = flush;
