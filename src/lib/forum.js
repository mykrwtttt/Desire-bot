// Forum lifecycle + helper/supporter logic (pure, testable).
export const FORUMS = ['help', 'resources', 'partner'];
// Lifecycle prompts run in #help and #partner only. #resources is a library:
// no resolved prompt, no helper mentions there.
export const LIFECYCLE_FORUMS = ['help', 'partner'];
export const HELPER_ROLE = { help: 'help-helper', resources: 'resources-helper', partner: 'partner-helper' };
export const HELPER_TARGET = 10;      // consistent contributions in one forum
export const SUPPORTER_BUMPS = 5;     // DISBOARD bumps -> supporter role
export const WAIT_MS = 7 * 24 * 60 * 60 * 1000;
export const FIRST_PROMPT_MS = 2 * 24 * 60 * 60 * 1000; // first prompt 2 days after post creation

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
// State machine:
// help:    resolved --yes--> close; --no--> need; need --yes--> helpers
//          (then back to resolved wait); need --no--> wait.
// partner: partner --yes--> partners (mention matches, then ask again in 7d);
//          partner --no--> partner-done (found / no longer looking: role
//          removed + post closed). Auto-close on 7d silence keeps the role.
// new --2d--> first ask (never immediate); wait --7d--> ask again;
// resolved/partner --7d no reply--> close.
export function nextStage(stage, answer) {
  if (stage === 'resolved') return answer === 'yes' ? 'close' : 'need';
  if (stage === 'need') return answer === 'yes' ? 'helpers' : 'wait';
  if (stage === 'partner') return answer === 'yes' ? 'partners' : 'partner-done';
  return stage;
}
export function dueAction(state, now) {
  if (!state || state.stage === 'close') return null;
  if (state.stage === 'new') {
    if (now - (state.askedAt || 0) < FIRST_PROMPT_MS) return null;
    return state.forum === 'partner' ? 'ask-partner' : 'ask-resolved';
  }
  if (now - (state.askedAt || 0) < WAIT_MS) return null;
  if (['resolved', 'need', 'partner'].includes(state.stage)) return 'close'; // no reply 7d
  if (['wait', 'helpers', 'partners'].includes(state.stage))
    return state.forum === 'partner' ? 'ask-partner' : 'ask-resolved';
  return null;
}
// Choice roles = onboarding picks (country, interests, goals...). Earned /
// structural roles never count toward a match.
const NON_CHOICE = /^(everyone|member|updates|supporter|mod|admin|owner|bump|lvl\s*\d+|level\s*\d+|.*\bhelper\b.*|looking for (a )?partner|partner)$/i;
export function isChoiceRole(name) {
  return !!name && !NON_CHOICE.test(String(name).trim());
}
export function matchScore(memberRoles, ownerRoles) {
  const owner = new Set((ownerRoles || []).filter(isChoiceRole).map(r => String(r).toLowerCase()));
  return (memberRoles || []).filter(r => isChoiceRole(r) && owner.has(String(r).toLowerCase())).length;
}
// Rank candidates for a mention: online first (best choice-role match first);
// only when nobody is online do offline members get mentioned, same ranking.
export function rankMatches(members, ownerId, ownerRoles = [], n = 3) {
  const pool = (members || []).filter(m => m.id !== ownerId && !m.bot)
    .map(m => ({ ...m, score: matchScore(m.roles, ownerRoles) }));
  const online = pool.filter(m => m.online);
  const ranked = (online.length ? online : pool)
    .sort((a, b) => b.score - a.score || String(a.id).localeCompare(String(b.id)));
  return ranked.slice(0, Math.min(n, ranked.length));
}
export function pickHelpers(members, ownerId, ownerRoles = [], n = 3) {
  return rankMatches(members, ownerId, ownerRoles, n);
}
// One prompt definition shared by the timer sweep, staff force commands and
// test previews, so wording/buttons/timers can never drift apart.
export function promptSpec(forum) {
  return forum === 'partner'
    ? { stage: 'partner', kind: 'partner', title: 'are you still looking for a partner?',
        lines: '» **Yes** — we will bring people who match you\n\n» **No** — you found a partner, or you are no longer looking. We close this post and remove your looking-for-partner role',
        flow: '» **Yes** — looking-for-partner members are mentioned, online and best match first, offline only if nobody is online\n\n» **No** — looking-for-partner role removed, post closed\n\n» **No reply for 7 days** — post closes, role stays' }
    : { stage: 'resolved', kind: 'resolved', title: 'is your issue resolved?',
        lines: '» **Yes** — we close this post\n\n» **No** — tell us, and we will get help to you',
        flow: '» **Yes** — post closes\n\n» **No** — bot asks if you still need help; **Yes** mentions 2–3 helpers, online and best match first, offline only if nobody is online; **No** waits 7 days and asks again\n\n» **No reply for 7 days** — post closes' };
}
// Staff force target check. Returns an error line, or null when forceable.
export function forceTargetError(forum, target) {
  if (!target?.isThread) return `Run this inside a #${forum} post, or pick one with the thread option.`;
  if (target.parentForum !== forum) return `That post is not in #${forum}.`;
  if (target.archived) return 'That post is archived. Reopen it first.';
  if (target.locked) return 'That post is locked. Unlock it first.';
  return null;
}
