// Pure /profile aggregation. Reads only the in-memory db record and role
// flags the caller resolved from cache — no member/history scans, and a
// lookup never creates a record for a user with no data.
import { levelProgress } from './xp.js';
import { supporterProgress, SUPPORTER_TARGET } from './supporter.js';
import { effectiveStreak, effectiveBest } from './streak.js';
import { SUPPORTER_BUMPS } from './forum.js';
import { createHash } from 'node:crypto';

export const HELPER_ROLE_KEYS = ['help-helper', 'resources-helper', 'partner-helper'];

// Card-photo links are member-supplied, so the bot only fetches
// public https image URLs: no private/local hosts, redirects are
// followed by hand and re-checked, size and type are capped.
const PRIVATE_HOST = /^(localhost|.*\.local|.*\.internal|0\.0\.0\.0|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|::1|f[cd][0-9a-f]{2}:.*|fe[89ab][0-9a-f]:.*|::ffff:(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.0\.0\.0)|::)$/i;
export const photoUrlOk = (value) => {
  try {
    const url = new URL(String(value || ''));
    return url.protocol === 'https:' && !PRIVATE_HOST.test(url.hostname)
      && !url.username && !url.password;
  } catch { return false; }
};
export async function fetchCardPhoto(value, fetchFn = fetch) {
  let url = String(value || '');
  for (let hop = 0; hop <= 3; hop++) {
    if (!photoUrlOk(url)) return null;
    let res;
    try {
      res = await fetchFn(url, { redirect: 'manual',
        signal: AbortSignal.timeout(5000) });
    } catch { return null; }
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const next = res.headers?.get?.('location');
      if (!next) return null;
      url = new URL(next, url).href;
      continue;
    }
    if (!res.ok) return null;
    const type = res.headers?.get?.('content-type') || '';
    if (!/^image\/(png|jpe?g|webp|gif)/i.test(type)) return null;
    const MAX = 5 * 1024 * 1024;
    const declared = Number(res.headers?.get?.('content-length') || 0);
    if (declared > MAX) return null;
    // Stream with a hard cap: a huge file is cut off at 5 MB,
    // never fully downloaded into memory first.
    if (res.body?.getReader) {
      const reader = res.body.getReader(), chunks = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > MAX) { await reader.cancel().catch(() => {}); return null; }
        chunks.push(value);
      }
      const buf = Buffer.concat(chunks);
      return buf.length ? buf : null;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length && buf.length <= MAX ? buf : null;
  }
  return null;
}
// Card photo is pinned to the exact bytes approved at buy/edit
// time: if the host later swaps the image, the card falls back
// to the avatar until the member saves it again.
export const photoHash = (buf) => buf
  ? createHash('sha256').update(buf).digest('hex') : null;
export const isGif = (buf) =>
  !!buf && buf.subarray(0, 4).toString('latin1') === 'GIF8';
export const HELPER_ROLE_LABELS = {
  'help-helper': 'help helper',
  'resources-helper': 'resources helper',
  'partner-helper': 'partner helper',
};

// db: whole store ({users}); held: {supporter, lookingPartner, helpers:[keys]}
// today: IST date string for effective streak. target: supporter target.
export function profileData(db, id, { today, target = SUPPORTER_TARGET, held = {} } = {}) {
  const users = db?.users || {};
  const rec = users[id] || {};
  const xp = Math.max(0, rec.xp || 0);
  const p = levelProgress(xp);
  // Rank without sorting: count records strictly above, ties share a rank.
  let above = 0;
  for (const r of Object.values(users)) if ((r?.xp || 0) > xp) above++;
  const rawStreak = rec.progressStreak || { count: 0, best: 0, lastDate: null };
  const sup = supporterProgress(rec, target);
  const bumps = Math.max(0, rec.bumps || 0);
  const helpers = HELPER_ROLE_KEYS.filter(k => (held.helpers || []).includes(k));
  return {
    hasData: !!users[id],
    level: p.level,
    xp: p.xp,
    intoLevel: p.intoLevel,
    neededForNext: p.neededForNext,
    rank: above + 1,
    total: Math.max(Object.keys(users).length, 1),
    streak: today ? effectiveStreak(rawStreak, today) : (rawStreak.count || 0),
    bestStreak: today ? effectiveBest(rawStreak, today) : (rawStreak.best || 0),
    supporter: {
      isSupporter: !!(held.supporter || rec.supporterGranted || sup.done || bumps >= SUPPORTER_BUMPS),
      help: sup.help, helpTarget: sup.helpTarget,
      learn: sup.learn, learnTarget: sup.learnTarget,
      bumps, bumpTarget: SUPPORTER_BUMPS,
    },
    helpers: helpers.map(k => HELPER_ROLE_LABELS[k]),
    lookingForPartner: !!held.lookingPartner,
    bumps,
  };
}
