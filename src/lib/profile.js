// Pure /profile aggregation. Reads only the in-memory db record and role
// flags the caller resolved from cache — no member/history scans, and a
// lookup never creates a record for a user with no data.
import { rankProgress } from './game.js';
import { supporterProgress, SUPPORTER_TARGET } from './supporter.js';
import { effectiveStreak, effectiveBest } from './streak.js';
import { SUPPORTER_BUMPS } from './forum.js';

export const HELPER_ROLE_KEYS = ['help-helper', 'resources-helper', 'partner-helper'];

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
  const p = rankProgress(xp);
  // Rank without sorting: count records strictly above, ties share a rank.
  let above = 0;
  for (const r of Object.values(users)) if ((r?.xp || 0) > xp) above++;
  const rawStreak = rec.progressStreak || { count: 0, best: 0, lastDate: null };
  const sup = supporterProgress(rec, target);
  const bumps = Math.max(0, rec.bumps || 0);
  const helpers = HELPER_ROLE_KEYS.filter(k => (held.helpers || []).includes(k));
  return {
    hasData: !!users[id],
    xp: p.xp,
    hunterRank: p.rank,
    nextRank: p.nextRank,
    xpToNextRank: p.neededForNext,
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
