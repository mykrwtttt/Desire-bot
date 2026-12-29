// Guided game system — pure logic (no discord.js, tests stay light).
// Solo Leveling style, clear words: personalized daily quest from the
// member's own goal, slow ranks, coins, guilds, anti-cheat proof rules.
import { levelFromXp } from './xp.js';

// Many ranks, slow climb. Role name = `rank ${name}` (bootsetup creates).
export const RANKS = [
  [0, 'E'], [5, 'D'], [12, 'C'], [23, 'B'], [38, 'A'], [57, 'S'], [85, 'SS'],
];
export const rankForLevel = (level) =>
  [...RANKS].reverse().find(([l]) => level >= l)?.[1] || 'E';
// Nickname shows rank in brackets: [E Rank] name — bot sets it, members cannot.
export const nicknameWithRank = (name, rank) => {
  const base = String(name || 'member')
    .replace(/^\[[^\]]+ Rank\]\s*/, '').replace(/\s*\[[^\]]+ Rank\]$/, '').trim() || 'member';
  return `${base} [${rank} Rank]`.slice(0, 32);
};
export const rankRoleName = (rank) => `rank ${rank}`;
export const nextRank = (level) => RANKS.find(([l]) => l > level) || null;

export const GOALS = ['body', 'study', 'chess', 'habits', 'coding', 'reading',
  'fitness', 'discipline', 'music', 'language', 'business', 'art',
  'exam', 'writing', 'money', 'mindfulness'];
export const GOAL_BUTTONS = GOALS.map(id => ({ id,
  label: id[0].toUpperCase() + id.slice(1) }));
const GOAL_WORD = { body: 'body training', study: 'study', chess: 'chess',
  habits: 'habit', coding: 'coding', reading: 'reading', fitness: 'workout',
  discipline: 'discipline', music: 'music practice', language: 'language practice',
  business: 'business work', art: 'art practice', exam: 'exam preparation',
  writing: 'writing', money: 'money skills', mindfulness: 'mindfulness' };
// Pre-made quest database: goal x rank. Higher rank = harder quest.
// 3 per cell, rotated by day so the daily quest keeps changing.
const RANK_TASK = {
  E: ['Do 15 minutes of {g} today', 'Do one small {g} session today', 'Start {g} for 10 minutes, no phone'],
  D: ['Do 25 minutes of {g} today', 'Finish one full {g} session today', 'Do {g} twice today, 15 minutes each'],
  C: ['Do 40 minutes of {g} today', 'Finish the hardest {g} task you have been avoiding', 'Do {g} for 30 minutes and write what you learned'],
  B: ['Do 60 minutes of {g} today', 'Teach one {g} thing to someone in #help', 'Do {g} morning and evening, 30 minutes each'],
  A: ['Do 90 minutes of deep {g} today', 'Finish a full {g} milestone today', 'Help two people with {g} and do your own session'],
  S: ['Do 2 hours of {g} today, full focus', 'Lead by example: {g} session plus help in #help', 'Beat your best {g} day today'],
  SS: ['Do 3 hours of {g} today', 'Do your hardest {g} challenge this week', 'Mentor a lower rank player in {g} today'],
};
export const QUEST_DB = Object.fromEntries(GOALS.map(g => [g,
  Object.fromEntries(Object.entries(RANK_TASK).map(([rank, tasks]) =>
    [rank, tasks.map(t => t.replace('{g}', GOAL_WORD[g]))]))]));

// Quest types rotate by day; proof is an action the bot can verify.
export const QUEST_TYPES = [
  { id: 'photo', xp: 50, coins: 20, proof: 'progress-photo',
    text: (g, t) => `Post a progress photo of your ${GOAL_WORD[g] || 'work'}${t ? ` (${t})` : ''} in #progress.` },
  { id: 'help', xp: 30, coins: 20, proof: 'help-reply',
    text: () => 'Help one person in #help. Write a real answer, not one word.' },
  { id: 'reply', xp: 20, coins: 20, proof: 'progress-reply',
    text: () => "Reply to someone's progress photo in #progress. Notice their work." },
  { id: 'focus', xp: 30, coins: 20, proof: 'focus-25',
    text: (g) => `Sit in silent focus for 25 minutes and do your ${GOAL_WORD[g] || 'work'}.` },
  { id: 'plan', xp: 20, coins: 20, proof: 'plan-message',
    text: (g, t) => `Write tomorrow's one small ${GOAL_WORD[g] || 'work'} task${t ? ` for ${t}` : ''} in #quest.` },
];
// Deterministic per user+day so the quest never changes mid-day.
export function questFor(userId, dateStr, rec = {}) {
  const seed = [...`${userId}:${dateStr}`].reduce((a, c) => a + c.charCodeAt(0), 0);
  const type = QUEST_TYPES[seed % QUEST_TYPES.length];
  const goal = GOALS.includes(rec.game?.goal) ? rec.game.goal : 'habits';
  const rank = rankForLevel(levelFromXp(rec.xp || 0));
  const pool = QUEST_DB[goal][rank] || QUEST_DB[goal].E;
  const task = pool[seed % pool.length];
  return { date: dateStr, type: type.id, xp: type.xp, coins: type.coins,
    proof: type.proof, goal, rank,
    text: `${task}. Proof: ${type.text(goal, rec.game?.task || '')}` };
}
export const TIPS = [
  'Tip: /profile shows your hunter card.',
  'Tip: /quest shows today\'s quest again.',
  'Tip: post progress photo daily, streak grows.',
  'Tip: spend coins on card perks in /coins shop.',
  'Tip: create a group with friends using /guild create.',
];
export const tipForDay = (dateStr) =>
  TIPS[[...String(dateStr)].reduce((a, c) => a + c.charCodeAt(0), 0) % TIPS.length];
export const ensureGame = (rec) => (rec.game ??= { coins: 0, questsDone: 0,
  goal: null, task: '', quest: null, guild: null, card: {}, lastCoinAt: {} });

// One quest per day, one reward. Returns {ok, reason} — proof checked
// by caller against quest.proof before calling completeQuest.
export function completeQuest(rec, dateStr) {
  const g = ensureGame(rec);
  if (!g.quest || g.quest.date !== dateStr) return { ok: false, reason: 'no-quest' };
  if (g.quest.done) return { ok: false, reason: 'already-done' };
  g.quest.done = true; g.questsDone++;
  rec.xp = (rec.xp || 0) + g.quest.xp;
  g.coins += g.quest.coins;
  return { ok: true, xp: g.quest.xp, coins: g.quest.coins,
    level: levelFromXp(rec.xp), rank: rankForLevel(levelFromXp(rec.xp)) };
}
// Missed yesterday's quest: -20 XP once, never below 0, no shame.
export function applyPenalty(rec, todayStr) {
  const g = ensureGame(rec);
  if (!g.quest || g.quest.done || g.quest.date >= todayStr || g.quest.penalized)
    return { ok: false };
  g.quest.penalized = true;
  rec.xp = Math.max(0, (rec.xp || 0) - 20);
  return { ok: true, xp: -20, missedDate: g.quest.date };
}

// Coins from bump/vote, cooldown so spam cannot farm them.
export const COIN_REWARDS = { bump: { coins: 10, cooldownMs: 2 * 3600e3 },
  vote: { coins: 15, cooldownMs: 12 * 3600e3 } };
export function awardCoins(rec, kind, now = Date.now()) {
  const r = COIN_REWARDS[kind]; if (!r) return { ok: false, reason: 'unknown' };
  const g = ensureGame(rec);
  if (g.lastCoinAt[kind] && now - g.lastCoinAt[kind] < r.cooldownMs)
    return { ok: false, reason: 'cooldown' };
  g.lastCoinAt[kind] = now; g.coins += r.coins;
  return { ok: true, coins: r.coins, balance: g.coins };
}

export const SHOP = [
  { id: 'bio', icon: '✎', name: 'Card bio', price: 100, use: 'One line about you on your hunter card' },
  { id: 'title', icon: '♛', name: 'Card title', price: 150, use: 'A title under your name, like Night Owl' },
  { id: 'colour', icon: '◆', name: 'Card colour', price: 200, use: 'Your hunter card colour' },
  { id: 'photo', icon: '▣', name: 'Card photo', price: 300, use: 'Your own photo on your hunter card' },
];
export function buyPerk(rec, perkId, value) {
  const perk = SHOP.find(p => p.id === perkId);
  if (!perk) return { ok: false, reason: 'unknown-perk' };
  const g = ensureGame(rec);
  if (g.coins < perk.price) return { ok: false, reason: 'not-enough', price: perk.price, balance: g.coins };
  const v = String(value || '').trim().slice(0, perkId === 'photo' ? 500 : 80);
  if (!v) return { ok: false, reason: 'empty-value' };
  if (perkId === 'photo' && !/^https:\/\//.test(v)) return { ok: false, reason: 'photo-must-be-https' };
  if (perkId === 'colour' && !/^#?[0-9a-f]{6}$/i.test(v)) return { ok: false, reason: 'colour-must-be-hex' };
  g.coins -= perk.price;
  g.card[perkId] = perkId === 'colour' ? parseInt(v.replace('#', ''), 16) : v;
  return { ok: true, perk, balance: g.coins };
}

// Guilds live in db.guilds: { nameLower: {name, leader, members:[], createdAt} }
export const guildNameOk = (n) => /^[a-z0-9][a-z0-9 -]{1,23}$/i.test(String(n || '').trim());
export function createGuild(db, userId, name, rec) {
  const g = ensureGame(rec);
  if (g.guild) return { ok: false, reason: 'already-in-guild' };
  if (!guildNameOk(name)) return { ok: false, reason: 'bad-name' };
  db.guilds ??= {};
  const key = name.trim().toLowerCase();
  if (db.guilds[key]) return { ok: false, reason: 'name-taken' };
  db.guilds[key] = { name: name.trim(), leader: userId, members: [userId], createdAt: Date.now() };
  g.guild = key;
  return { ok: true, guild: db.guilds[key] };
}
export function joinGuild(db, userId, name, rec) {
  const g = ensureGame(rec);
  if (g.guild) return { ok: false, reason: 'already-in-guild' };
  const guild = db.guilds?.[String(name || '').trim().toLowerCase()];
  if (!guild) return { ok: false, reason: 'not-found' };
  if (guild.members.length >= 30) return { ok: false, reason: 'full' };
  guild.members.push(userId); g.guild = guild.name.toLowerCase();
  return { ok: true, guild };
}
export function leaveGuild(db, userId, rec) {
  const g = ensureGame(rec);
  const guild = g.guild && db.guilds?.[g.guild];
  if (!guild) { g.guild = null; return { ok: false, reason: 'not-in-guild' }; }
  guild.members = guild.members.filter(m => m !== userId);
  const name = guild.name;
  if (!guild.members.length) delete db.guilds[g.guild];
  else if (guild.leader === userId) guild.leader = guild.members[0];
  g.guild = null;
  return { ok: true, name };
}
export const guildXp = (db, guild) =>
  (guild?.members || []).reduce((a, id) => a + (db.users[id]?.game?.questsDone || 0) * 10 +
    (db.users[id]?.xp || 0), 0);

// Anti-cheat proof checks (pure parts).
export const helpProofOk = ({ words, isOwnPost }) => !isOwnPost && words >= 8;
export const replyProofOk = ({ repliedAuthorId, userId }) =>
  !!repliedAuthorId && repliedAuthorId !== userId;
export const focusProofOk = (minutes) => minutes >= 25;
