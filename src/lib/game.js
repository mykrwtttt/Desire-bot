// Guided game system — pure logic (no discord.js, tests stay light).
// Solo Leveling style, clear words: personalized daily quest from the
// member's own goal, slow ranks, coins, guilds, anti-cheat proof rules.
import { levelFromXp } from './xp.js';
import { buildQuestBank, pickBankTask } from './questBank.js';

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
// Quest task bank (questBank.js): goal x rank, 8 proper tasks per
// cell, load scaled by rank — E about 1 hour of study, SS up to
// 6 hours (da, 2026-12-30). Goal tasks only — never another
// quest's action (help/mentor/reply). A task that names a
// different channel than its proof reads as a mismatch on the
// card, so each quest type below owns its full DO THIS list and
// task + proof always match.
export const QUEST_BANK = buildQuestBank(GOALS);
export const QUEST_DB = Object.fromEntries(GOALS.map(g => [g,
  Object.fromEntries(Object.entries(QUEST_BANK[g]).map(([rank, tasks]) =>
    [rank, tasks.map(t => t.text)]))]));

// One quest per member per IST day (da, 2026-12-30): ONE card with
// a DO THIS list of 4 real tasks — a body item, a goal/study item,
// one server-activity item, and one more bank task from another
// area (habits/discipline, rotating, never repeating
// another item's area). Bank tasks come from the rank task bank,
// load scaled by rank. Proof is NOT a list task: it is a small
// note under the list. Reward is +50 XP and +20 coins TOTAL, paid
// once when the whole list is done. Items are tracked internally;
// each bank task needs its own proof photo in ﹒progress, the
// server item needs its own verified action. No item can pay
// twice, one action completes at most one item.
export const QUEST_DAILY_CAP = 1;
export const QUEST_XP = 50;
export const QUEST_COINS = 20;
export const QUEST_PROOF_NOTE =
  'Note: post a proof photo in ﹒progress for each task — no proof, no XP';
// Universal light areas for the 4th task: fits every goal, load
// still scales by rank in the bank.
export const EXTRA_GOALS = ['habits', 'discipline'];
// Server-activity items rotate by day; proof is an action the bot
// can verify (help answer, progress reply, guild create/join/invite).
export const SERVER_ITEMS = [
  { id: 'help', proof: 'help-reply',
    text: 'Help one person in ﹒help — write a real answer, not one word' },
  { id: 'guild', proof: 'guild',
    text: 'Talk to someone and build a guild with them — /guild create, or join one together' },
  { id: 'reply', proof: 'progress-reply',
    text: "Reply to someone's progress photo in ﹒progress — say what you noticed in their work" },
];
const seedOf = (userId, dateStr) =>
  [...`${userId}:${dateStr}`].reduce((a, c) => a + c.charCodeAt(0), 0);

// Multi-goal selection (da, 2026-12-30): a member picks as many
// goals as they like, one tap at a time. State on rec.game:
//   goals        — the active set today's quest is made from
//   goal         — legacy mirror of goals[0] (old records/cards)
//   draftGoals   — first-time picks, before Start quest is tapped
//   nextGoals    — picks made in /quest-list; they apply from
//   nextGoalsFrom  that date (tomorrow), never to today's quest
// Toggling only edits draft/next — today's stored list is never
// rebuilt, so switching goals cannot reroll or farm the reward.
export const cleanGoals = (list) => GOALS.filter(g =>
  Array.isArray(list) && list.includes(g));
export const activeGoals = (rec) => {
  const goals = cleanGoals(rec?.game?.goals);
  if (goals.length) return goals;
  return GOALS.includes(rec?.game?.goal) ? [rec.game.goal] : [];
};
// The set a quest for dateStr is made from (pure read: previews
// never write). A pending set counts only once its date arrives.
export function goalsForDate(rec, dateStr) {
  const next = cleanGoals(rec?.game?.nextGoals);
  if (next.length && rec.game.nextGoalsFrom &&
      rec.game.nextGoalsFrom <= dateStr) return next;
  const active = activeGoals(rec);
  return active.length ? active : ['habits'];
}
// What the options card shows lit: first-time draft, else the
// pending set if one is waiting, else the active set.
export function selectedGoals(rec) {
  if (!activeGoals(rec).length) return cleanGoals(rec?.game?.draftGoals);
  const next = cleanGoals(rec?.game?.nextGoals);
  return next.length ? next : activeGoals(rec);
}
export const nextDayStr = (dateStr) => {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};
const syncGoalMirror = (g) => {
  g.goals = activeGoals({ game: g });
  g.goal = g.goals[0] || null;
};
// A pending set whose date has arrived becomes the active set.
// Today's already-stored list is untouched either way.
export function promoteNextGoals(rec, dateStr) {
  const g = ensureGame(rec);
  syncGoalMirror(g);
  const next = cleanGoals(g.nextGoals);
  if (next.length && g.nextGoalsFrom && g.nextGoalsFrom <= dateStr) {
    g.goals = next; g.goal = next[0];
    g.nextGoals = null; g.nextGoalsFrom = null;
    return true;
  }
  return false;
}
// One tap on a goal button: toggle it in the draft (first time)
// or in the pending set for tomorrow. An active member always
// keeps at least one goal. Returns the new lit set.
export function toggleGoal(rec, goal, todayStr) {
  const g = ensureGame(rec);
  promoteNextGoals(rec, todayStr);
  if (!GOALS.includes(goal))
    return { ok: false, selected: selectedGoals(rec) };
  if (!g.goals.length) {
    const draft = cleanGoals(g.draftGoals);
    g.draftGoals = draft.includes(goal)
      ? draft.filter(x => x !== goal) : cleanGoals([...draft, goal]);
    return { ok: true, firstTime: true, selected: g.draftGoals };
  }
  const base = cleanGoals(g.nextGoals).length
    ? cleanGoals(g.nextGoals) : [...g.goals];
  if (base.includes(goal) && base.length === 1)
    return { ok: false, reason: 'keep-one', selected: base };
  const picked = base.includes(goal)
    ? base.filter(x => x !== goal) : cleanGoals([...base, goal]);
  if (picked.join() === g.goals.join()) {
    g.nextGoals = null; g.nextGoalsFrom = null; // back to active
  } else {
    g.nextGoals = picked;
    g.nextGoalsFrom = nextDayStr(todayStr);
  }
  return { ok: true, firstTime: false, selected: picked,
    pending: !!g.nextGoals, from: g.nextGoalsFrom };
}
// First-time Start quest: the draft becomes the active set and
// today's quest is made from it right away.
export function startGoals(rec) {
  const g = ensureGame(rec);
  syncGoalMirror(g);
  if (g.goals.length) return g.goals;
  const draft = cleanGoals(g.draftGoals);
  if (!draft.length) return null;
  g.goals = draft; g.goal = draft[0];
  g.draftGoals = []; g.nextGoals = null; g.nextGoalsFrom = null;
  return g.goals;
}
// Deterministic per user+day so the list never changes mid-day.
// Bank tasks avoid recently given ones (rec.game.recentTasks,
// recorded by ensureQuests when a list is actually created) —
// same rank for days, never the same task day after day; a task
// only returns once its pool is used up. Pure: reads history,
// never writes it, so previews stay read-only.
export function questFor(userId, dateStr, rec = {}) {
  const seed = seedOf(userId, dateStr);
  const goals = goalsForDate(rec, dateStr);
  const goal = goals[0];
  const rank = rankForLevel(levelFromXp(rec.xp || 0));
  const recent = rec.game?.recentTasks;
  const pick = (g, off) => pickBankTask(
    QUEST_BANK[g][rank] || QUEST_BANK[g].E, recent, seed + off);
  // Mixed areas: body always on the list (fitness when that is
  // picked without body). The other two bank slots come from the
  // member's selected set: with 2+ goals left after the body
  // slot, a pair of them rotates by day so every picked goal
  // gets its turn; with one, it takes the goal slot and the 4th
  // task stays the rotating habits/discipline area; with none
  // (only body/fitness picked) the goal slot is study, as before.
  const bodyGoal = goals.includes('fitness') &&
    !goals.includes('body') ? 'fitness' : 'body';
  const pool = goals.filter(g => g !== bodyGoal);
  const extraHash = [...`${userId}:${dateStr}:extra`]
    .reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  let otherGoal, extraGoal;
  if (pool.length >= 2) {
    const at = extraHash % pool.length;
    otherGoal = pool[at];
    extraGoal = pool[(at + 1) % pool.length];
  } else {
    otherGoal = pool[0] || 'study';
    const extraAreas = EXTRA_GOALS.filter(g =>
      g !== bodyGoal && g !== otherGoal);
    extraGoal = extraAreas[extraHash % extraAreas.length];
  }
  const bodyTask = pick(bodyGoal, 0);
  const otherTask = pick(otherGoal, 7);
  const server = SERVER_ITEMS[seed % SERVER_ITEMS.length];
  const extraTask = pick(extraGoal, 14);
  const items = [
    { kind: bodyGoal, proof: 'progress-photo', taskId: bodyTask.id,
      text: bodyTask.text, done: false },
    { kind: otherGoal, proof: 'progress-photo', taskId: otherTask.id,
      text: otherTask.text, done: false },
    { kind: 'server', proof: server.proof, text: server.text, done: false },
    { kind: extraGoal, proof: 'progress-photo', taskId: extraTask.id,
      text: extraTask.text, done: false },
  ];
  const lines = items.map(i => i.text);
  return { date: dateStr, slot: 0, type: 'daily', xp: QUEST_XP,
    coins: QUEST_COINS, goal, goals, rank, items, lines,
    proofNote: QUEST_PROOF_NOTE, done: false,
    text: [...lines, QUEST_PROOF_NOTE].map(l => `${l}.`).join(' ') };
}
export const questsFor = (userId, dateStr, rec = {}) =>
  [questFor(userId, dateStr, rec)];
export const TIPS = [
  'Tip: /profile show shows your hunter card.',
  'Tip: /quest shows today\'s quest again.',
  'Tip: post progress photo daily, streak grows.',
  'Tip: spend coins on card perks in /coins shop.',
  'Tip: create a group with friends using /guild create.',
];
export const tipForDay = (dateStr) =>
  TIPS[[...String(dateStr)].reduce((a, c) => a + c.charCodeAt(0), 0) % TIPS.length];
export const ensureGame = (rec) => (rec.game ??= { coins: 0, questsDone: 0,
  goal: null, goals: [], draftGoals: [], nextGoals: null,
  nextGoalsFrom: null, task: '', quests: [], recentTasks: [],
  guild: null, card: {}, lastCoinAt: {} });

// Stored quests, migrating the old single g.quest record.
export function storedQuests(rec) {
  const g = ensureGame(rec);
  if (!Array.isArray(g.quests)) g.quests = [];
  if (g.quest && !g.quests.some(q => q.date === g.quest.date &&
      (q.slot ?? 0) === (g.quest.slot ?? 0)))
    g.quests.push({ slot: 0, ...g.quest });
  delete g.quest;
  return g.quests;
}
const itemsDone = (q) => Array.isArray(q?.items)
  ? q.items.filter(i => i.done).length : q?.done ? 1 : 0;
// Today's one quest list. Goal picks never rebuild it (they
// apply from tomorrow); a pending set whose date arrived is
// promoted first, so a fresh list that day uses the new set.
// Old-format stored quests (the 4-card system)
// convert: items already done under it stay done, and a fully
// done old day stays done with no second reward.
export function ensureQuests(rec, userId, dateStr, { regenerate = false } = {}) {
  const g = ensureGame(rec);
  promoteNextGoals(rec, dateStr);
  if (!Array.isArray(g.recentTasks)) g.recentTasks = [];
  const today = storedQuests(rec).filter(q => q.date === dateStr);
  const current = today.find(q => Array.isArray(q.items));
  // A stored list from before the 4th real task (3 items, proof
  // as a list line) upgrades to the 4-task list while nothing is
  // done yet; a part-done list keeps its original items.
  const outdated = current && current.items.length < 4 &&
    !current.done && itemsDone(current) === 0;
  if (current && !outdated &&
      (!regenerate || current.done || itemsDone(current) > 0)) {
    g.quests = [current];
    return g.quests;
  }
  const q = questFor(userId, dateStr, rec);
  // Record bank tasks as given, so rotation avoids them until
  // their pools are used up. A regenerated list's replaced tasks
  // stay in history, so they cannot come straight back.
  for (const item of q.items) {
    if (item.taskId)
      g.recentTasks = [...g.recentTasks.filter(id => id !== item.taskId),
        item.taskId].slice(-32);
  }
  if (!current && today.length) {
    const doneBefore = today.filter(x => x.done).length;
    q.items.forEach((item, i) => { item.done = i < doneBefore; });
    if (doneBefore >= q.items.length) q.done = true;
  }
  g.quests = [q];
  return g.quests;
}
// Complete the first unfinished item matching the verified proof
// (no proof = first unfinished). The +50 XP / +20 coins reward
// pays once, only when the whole list is done. Quest XP is not
// limited by the progress-photo level-up rule.
export function completeQuest(rec, dateStr, proof = null) {
  const g = ensureGame(rec);
  const q = storedQuests(rec).find(x => x.date === dateStr &&
    Array.isArray(x.items));
  if (!q) return { ok: false, reason: 'no-quest' };
  const item = q.items.find(i => !i.done && (!proof || i.proof === proof));
  if (!item) return { ok: false,
    reason: q.items.every(i => i.done) ? 'all-done' : 'no-matching-item' };
  item.done = true;
  const doneCount = itemsDone(q);
  const complete = doneCount === q.items.length;
  let xp = 0, coins = 0;
  if (complete && !q.done) {
    q.done = true; g.questsDone = (g.questsDone || 0) + 1;
    xp = q.xp; coins = q.coins;
    rec.xp = (rec.xp || 0) + xp;
    g.coins = (g.coins || 0) + coins;
  }
  return { ok: true, quest: q, item, complete, xp, coins, doneCount,
    total: q.items.length, remaining: q.items.length - doneCount,
    level: levelFromXp(rec.xp), rank: rankForLevel(levelFromXp(rec.xp)) };
}
// Missed a whole day (no item done): -20 XP once, never below 0,
// no shame. Doing even one item avoids it.
export function applyPenalty(rec, todayStr) {
  const past = storedQuests(rec).filter(q => q.date < todayStr);
  if (!past.length || past.some(q => q.penalized || itemsDone(q) > 0))
    return { ok: false };
  past.forEach(q => { q.penalized = true; });
  rec.xp = Math.max(0, (rec.xp || 0) - 20);
  return { ok: true, xp: -20, missedDate: past[0].date };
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

// Shop perks (da flow, 2026-12-30): every perk renders on the
// hunter card — bio line, title, accent colour, custom photo and
// the glowing ring around the photo. Buying once owns it forever;
// changing the value after that is free (/profile edit).
export const SHOP = [
  { id: 'bio', icon: '✎', name: 'Card bio', price: 100, use: 'One line about you on your hunter card' },
  { id: 'title', icon: '♛', name: 'Card title', price: 150, use: 'A title beside your name, like Night Owl' },
  { id: 'colour', icon: '◆', name: 'Card colour', price: 200, use: 'Your hunter card accent colour' },
  { id: 'ring', icon: '◎', name: 'Card ring', price: 250, use: 'A glowing ring around your card photo, your colour' },
  { id: 'photo', icon: '▣', name: 'Card photo', price: 300, use: 'Your own photo on your hunter card' },
];
export const PERK_LIMITS = { bio: 120, title: 40, colour: 7, ring: 7, photo: 500 };
const cardOf = (rec) => {
  const g = ensureGame(rec);
  if (!g.card || typeof g.card !== 'object') g.card = {};
  return g.card;
};
// Owned = the key exists (colour/ring 0 = black is a real value).
export const ownedPerks = (rec) => {
  const card = rec?.game?.card || {};
  return SHOP.filter(p => Object.hasOwn(card, p.id));
};
export const perkValueText = (rec, perkId) => {
  const v = rec?.game?.card?.[perkId];
  if (v === undefined || v === null) return '';
  return (perkId === 'colour' || perkId === 'ring')
    ? `#${Number(v).toString(16).padStart(6, '0')}` : String(v);
};
// Validate + normalise one perk value. Returns {ok, value} with
// colour/ring stored as a number, the rest as clean text.
export function validatePerkValue(perkId, value) {
  const perk = SHOP.find(p => p.id === perkId);
  if (!perk) return { ok: false, reason: 'unknown-perk' };
  const v = String(value || '').trim().slice(0, PERK_LIMITS[perkId]);
  if (!v) return { ok: false, reason: 'empty-value' };
  if (perkId === 'photo') {
    let url;
    try { url = new URL(v); } catch { return { ok: false, reason: 'photo-must-be-https' }; }
    if (url.protocol !== 'https:' || /\s/.test(v))
      return { ok: false, reason: 'photo-must-be-https' };
    return { ok: true, perk, value: v };
  }
  if (perkId === 'colour' || perkId === 'ring') {
    if (!/^#?[0-9a-f]{6}$/i.test(v)) return { ok: false, reason: 'colour-must-be-hex' };
    return { ok: true, perk, value: parseInt(v.replace('#', ''), 16) };
  }
  // Bio/title: one clean line, no mentions/links on the card.
  const text = v.replace(/\s+/g, ' ')
    .replace(/<@[!&]?\d+>/g, '').replace(/@(everyone|here)\b/g, '').trim();
  if (!text) return { ok: false, reason: 'empty-value' };
  return { ok: true, perk, value: text };
}
// Free change of an owned perk (/profile edit). Never charges.
export function setPerkValue(rec, perkId, value) {
  const card = cardOf(rec);
  if (!Object.hasOwn(card, perkId)) return { ok: false, reason: 'not-owned' };
  const r = validatePerkValue(perkId, value);
  if (!r.ok) return r;
  card[perkId] = r.value;
  return { ok: true, perk: r.perk, balance: ensureGame(rec).coins, charged: 0 };
}
export function buyPerk(rec, perkId, value) {
  const perk = SHOP.find(p => p.id === perkId);
  if (!perk) return { ok: false, reason: 'unknown-perk' };
  const g = ensureGame(rec);
  // Already owned: buying again is just a free edit, never a
  // second charge for the same perk.
  if (Object.hasOwn(cardOf(rec), perkId)) {
    const r = setPerkValue(rec, perkId, value);
    return r.ok ? { ...r, alreadyOwned: true } : r;
  }
  const r = validatePerkValue(perkId, value);
  if (!r.ok) return r;
  if (g.coins < perk.price) return { ok: false, reason: 'not-enough', price: perk.price, balance: g.coins };
  g.coins -= perk.price;
  cardOf(rec)[perkId] = r.value;
  return { ok: true, perk, balance: g.coins, charged: perk.price };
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
