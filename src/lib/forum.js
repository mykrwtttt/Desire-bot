// Forum lifecycle + helper/supporter logic (pure, testable).
export const FORUMS = ['help', 'resources', 'partner'];
export const HELPER_ROLE = { help: 'help-helper', resources: 'resources-helper', partner: 'partner-helper' };
export const HELPER_TARGET = 10;      // consistent contributions in one forum
export const SUPPORTER_BUMPS = 5;     // DISBOARD bumps -> supporter role
export const WAIT_MS = 7 * 24 * 60 * 60 * 1000;

export function countContribution(rec, forum) {
  rec.forumHelp ??= {};
  rec.forumHelp[forum] = (rec.forumHelp[forum] || 0) + 1;
  return { count: rec.forumHelp[forum], earned: rec.forumHelp[forum] >= HELPER_TARGET };
}
export function countBump(rec) {
  rec.bumps = (rec.bumps || 0) + 1;
  return { count: rec.bumps, earned: rec.bumps >= SUPPORTER_BUMPS };
}
// DISBOARD success reply mentions the bumper; cooldown/fail replies don't count.
export function isBumpSuccess(text) {
  return /bump done|check it on disboard|bumped/i.test(String(text || '')) &&
    !/wait|cooldown|try again/i.test(String(text || ''));
}
// State machine: resolved --yes--> close; --no--> need; need --yes--> helpers
// (then back to resolved wait); need --no--> wait; wait --7d--> resolved;
// resolved --7d no reply--> close.
export function nextStage(stage, answer) {
  if (stage === 'resolved') return answer === 'yes' ? 'close' : 'need';
  if (stage === 'need') return answer === 'yes' ? 'helpers' : 'wait';
  return stage;
}
export function dueAction(state, now) {
  if (!state || state.stage === 'close') return null;
  if (now - (state.askedAt || 0) < WAIT_MS) return null;
  if (state.stage === 'resolved' || state.stage === 'need') return 'close'; // no reply 7d
  if (state.stage === 'wait' || state.stage === 'helpers') return 'ask-resolved';
  return null;
}
export function pickHelpers(members, ownerId, n = 3, rnd = Math.random) {
  const pool = members.filter(m => m.id !== ownerId && !m.bot && m.online);
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  return pool.slice(0, Math.min(n, pool.length));
}
