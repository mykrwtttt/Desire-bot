import { isProgressPhoto } from './streak.js';
export const xpToNextLevel = (l) => 5*l*l + 50*l + 100;
export function xpForLevel(level){let t=0;for(let n=0;n<level;n++)t+=xpToNextLevel(n);return t;}
export function levelFromXp(xp){let l=0,r=Math.max(0,Math.floor(xp));while(r>=xpToNextLevel(l)){r-=xpToNextLevel(l);l++;}return l;}
export function levelProgress(xp){const total=Math.max(0,Math.floor(xp)),level=levelFromXp(total);return{level,xp:total,intoLevel:total-xpForLevel(level),neededForNext:xpForLevel(level+1)-total};}
export const xpGain=(rand=Math.random,min=15,max=25)=>{const lo=Math.max(0,Math.min(min,max));const hi=Math.max(lo,max);return lo+Math.floor(rand()*(hi-lo+1));};
export const canGainXp=(last,now,cd=60_000)=>!last||now-last>=cd;
// XP rule (da, 2026-12-29): chat gives NO XP and no level-up. Only a
// photo attachment in #progress earns message XP (15-25, 60s cooldown,
// 40 gains/IST day). Quest rewards still give XP + coins, and streaks
// are unchanged. Photo definition matches streak/quest proof exactly.
// Level-up rule (da, 2026-12-30): progress photos can level you up
// only ONCE per IST day. The gain that levels you up pays in full;
// after that, progress photos give no XP until the next IST day
// (streak still counts, quests still pay XP + coins). A level-up
// from quest XP does not use up the progress level-up.
export const XP_DAILY_GAIN_CAP = 40;
// Hidden payout point (da, 2026-12-30): streak counts on the first
// progress photo, but progress XP does NOT pay on it. Each day a
// random task number from 2..taskCount is picked secretly; XP pays
// once, only when that many valid progress photos are in. One fake
// photo therefore earns nothing.
export const progressXpCapped = (rec, dateStr) =>
  rec.progressLevelUpDay === dateStr ||
  (rec.progressXpDay?.date === dateStr && rec.progressXpDay.paid);
export function applyProgressXp(rec, dateStr, gain,
  { taskCount = 4, rand = Math.random } = {}) {
  const level = levelFromXp(rec.xp || 0);
  if (progressXpCapped(rec, dateStr))
    return { ok: false, reason: 'paid-today', xp: 0, level };
  if (rec.progressXpDay?.date !== dateStr) {
    const max = Math.max(2, Math.floor(taskCount) || 4);
    rec.progressXpDay = { date: dateStr, count: 0,
      target: 2 + Math.floor(rand() * (max - 1)), paid: false };
  }
  const day = rec.progressXpDay;
  day.count++;
  if (day.count < day.target)
    return { ok: true, waiting: true, xp: 0,
      levelBefore: level, level, levelledUp: false };
  day.paid = true;
  rec.xp = (rec.xp || 0) + gain;
  const after = levelFromXp(rec.xp);
  if (after > level) rec.progressLevelUpDay = dateStr;
  return { ok: true, xp: gain, levelBefore: level, level: after,
    levelledUp: after > level };
}
export const isProgressXpPost = ({ inProgress = false, attachments = [] } = {}) =>
  !!inProgress && [...attachments].some(isProgressPhoto);
// Level reward roles (config role keys). mod/admin are manual staff
// roles — never auto-granted by XP (no lvl-25 escalation).
export const LEVEL_REWARDS=[[5,'lvl5'],[10,'lvl10']];
export const earnedRewardKeys=(level)=>LEVEL_REWARDS.filter(([l])=>level>=l).map(([,k])=>k);
// Pure sync plan: given level + reward keys currently held, what to
// add/remove so held reward roles exactly match the level.
export function rewardSync(level,heldKeys){
  const earned=new Set(earnedRewardKeys(level)),held=new Set(heldKeys);
  return{add:[...earned].filter(k=>!held.has(k)),
    remove:LEVEL_REWARDS.map(([,k])=>k).filter(k=>held.has(k)&&!earned.has(k))};
}
