// Guided game system — pure logic (no discord.js, tests stay light).
// Solo Leveling style, clear words: personalized daily quest from the
// member's own goal, slow ranks, coins, guilds, anti-cheat proof rules.
import { levelFromXp } from './xp.js';
import { buildQuestBank, pickBankTask, bankTaskText, goalKind } from './questBank.js';

// Many ranks, slow climb. Role name = `rank ${name}` (bootsetup creates).
export const RANKS = [
  [0, 'E'], [5, 'D'], [12, 'C'], [23, 'B'], [38, 'A'], [57, 'S'], [85, 'SS'],
];
export const rankForLevel = (level) =>
  [...RANKS].reverse().find(([l]) => level >= l)?.[1] || 'E';
// SS prestige display (audit 57): stars bought at the top rank
// show as SS★n everywhere the rank shows — nickname, hunter
// card, quest card, leaderboard, profile. Below SS, stars show
// separately (★n) so the rank itself stays clean.
export const rankLabel = (rank, prestige = 0) =>
  rank === 'SS' && prestige > 0 ? `SS★${prestige}` : rank;
export const prestigeSuffix = (rank, prestige = 0) =>
  prestige > 0 && rank !== 'SS' ? ` · ★${prestige}` : '';
// Nickname shows rank in brackets: name [E Rank] — bot sets it,
// members cannot. The server owner's nickname cannot be edited
// by any bot (audit 54), so their rank shows on their card,
// leaderboard row and profile instead.
export const nicknameWithRank = (name, rank, prestige = 0) => {
  const base = String(name || 'member')
    .replace(/^\[[^\]]+ Rank\]\s*/, '').replace(/\s*\[[^\]]+ Rank\]$/, '').trim() || 'member';
  const suffix = ` [${rankLabel(rank, prestige)} Rank]`;
  // Discord nicknames cap at 32 chars: trim the NAME, never the
  // rank suffix (a sliced "[SS Ra" reads broken and loses rank).
  return base.slice(0, Math.max(1, 32 - suffix.length)).trimEnd() + suffix;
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
// a DO THIS list of real tasks — a body item, tasks from the
// member's picked goals, and one server-activity item. More
// picked goals = more tasks (4 up to 8), so every picked goal
// gets its turn fast instead of rotating for a week; past 6
// goals the list stays at 8 and the goal window rotates daily.
// Total load is capped by rank (budget below): more tasks means
// each task is shorter, never an impossible day — SS whole quest
// is about 6 hours across all tasks, not 6 hours per task.
// Proof is NOT a list task: it is a small note under the list.
// Reward grows with list size (+50 XP/+20 coins at 4 tasks,
// +10 XP/+5 coins per extra task). 70% pays per finished task,
// the rest is a completion bonus for the whole list, so partial
// progress still counts but finishing pays best. Items are
// tracked internally; each bank task needs its own proof photo
// in ﹒progress, the server item its own verified action. No
// item can pay twice, one action completes at most one item.
export const QUEST_DAILY_CAP = 1;
export const QUEST_XP = 50;
export const QUEST_COINS = 20;
export const QUEST_MAX_TASKS = 8;
export const questTaskCount = (goalCount) =>
  Math.min(QUEST_MAX_TASKS, Math.max(4, (goalCount || 1) + 2));
export const questReward = (taskCount) => ({
  xp: QUEST_XP + Math.max(0, taskCount - 4) * 10,
  coins: QUEST_COINS + Math.max(0, taskCount - 4) * 5,
});
// Whole-quest minutes budget by rank, split across bank tasks
// weighted by kind (deep work gets the biggest share).
export const QUEST_LOAD_BUDGET = { E: 90, D: 120, C: 160, B: 210,
  A: 260, S: 310, SS: 360 };
const KIND_WEIGHT = { deep: 2, body: 1, light: 0.7 };
export const QUEST_PROOF_NOTE =
  'Note: post a proof photo in ﹒progress for each task — no proof, no XP';
// Universal light areas: fits every goal, load still scales.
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
    // No quest created for today yet (before the morning card,
    // or never opened /quest): the new set applies to today's
    // quest, no pointless day of waiting. Once today's list
    // exists it is locked — changes start tomorrow, so goals
    // can never reroll a list already in progress.
    const todayExists = (g.quests || []).some(q =>
      q.date === todayStr && Array.isArray(q.items));
    g.nextGoalsFrom = todayExists ? nextDayStr(todayStr) : todayStr;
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
  // One-time starter coins so the first card perk is days away,
  // not a week of grinding.
  if (!g.starterCoins) { g.starterCoins = true; g.coins += 50; }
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
  const taskCount = questTaskCount(goals.length);
  const { xp, coins } = questReward(taskCount);
  // Body always on the list (fitness when that is picked without
  // body). Body + fitness are the same slot: fitness never takes
  // a second slot when body is already on the card.
  const bodyGoal = goals.includes('fitness') &&
    !goals.includes('body') ? 'fitness' : 'body';
  const pool = goals.filter(g => g !== bodyGoal &&
    !(bodyGoal === 'body' && g === 'fitness'));
  // Bank slots besides body + server. The picked goals fill them
  // first, as a daily rotating window, so with many goals every
  // goal gets its turn within a couple of days; with few goals
  // the universal habits/discipline area fills the gap — except
  // when only body/fitness/habits/discipline was picked, where a
  // second task from the picked area respects the choice instead
  // of forcing study/discipline on them.
  const otherSlots = taskCount - 2;
  const dayNum = Math.floor(Date.parse(dateStr) / 86_400_000);
  // Window jumps by its own size each day, so consecutive days
  // cover new goals: even 16 picked goals all appear within
  // about 3 days.
  const at = pool.length
    ? (((dayNum * otherSlots) % pool.length) + pool.length) % pool.length : 0;
  const rotated = pool.map((_, i) => pool[(at + i) % pool.length]);
  const otherGoals = rotated.slice(0, otherSlots);
  const extraHash = [...`${userId}:${dateStr}:extra`]
    .reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const fillers = EXTRA_GOALS.filter(g =>
    g !== bodyGoal && !otherGoals.includes(g));
  while (otherGoals.length < otherSlots) {
    const onlyLight = pool.length === 1 &&
      EXTRA_GOALS.includes(pool[0]);
    if (fillers.length && !onlyLight &&
        !(pool.length === 0 && otherGoals.length >= 1))
      otherGoals.push(fillers[extraHash % fillers.length]);
    else otherGoals.push(pool[0] || bodyGoal);
    // A filler is used at most once; repeats come from the
    // member's own picked area.
    for (let i = fillers.length - 1; i >= 0; i--)
      if (otherGoals.includes(fillers[i])) fillers.splice(i, 1);
  }
  // Pick bank tasks, avoiding recently given ones and never the
  // same action twice on one card (repeat-area slots included).
  const usedIds = new Set();
  const pick = (g, off) => {
    const poolTasks = QUEST_BANK[g][rank] || QUEST_BANK[g].E;
    let task = pickBankTask(poolTasks, recent, seed + off);
    if (usedIds.has(task.id))
      task = poolTasks.find(t => !usedIds.has(t.id)) || task;
    usedIds.add(task.id);
    return task;
  };
  const bankGoals = [bodyGoal, ...otherGoals];
  const bankTasks = bankGoals.map((g, i) => pick(g, i * 7));
  // Load balance: split the rank budget by kind weight, rounded
  // to 10 minutes, at least 20, never above the task's own rank
  // load. More tasks = shorter tasks, total stays human.
  const budget = QUEST_LOAD_BUDGET[rank] || QUEST_LOAD_BUDGET.E;
  const seenKind = new Set();
  const weights = bankTasks.map((t, i) => {
    const w = KIND_WEIGHT[t.kind] || 1;
    // A repeat-area second task carries half weight, so two
    // body sessions never stack into an unsafe day.
    const repeat = seenKind.has(bankGoals[i]);
    seenKind.add(bankGoals[i]);
    return repeat ? w / 2 : w;
  });
  const wSum = weights.reduce((a, w) => a + w, 0);
  const minutes = bankTasks.map((t, i) => Math.min(t.minutes,
    Math.max(20, Math.round(budget * weights[i] / wSum / 10) * 10)));
  const server = SERVER_ITEMS[seed % SERVER_ITEMS.length];
  const bankItem = (i) => ({ kind: bankGoals[i],
    proof: 'progress-photo', taskId: bankTasks[i].id,
    minutes: minutes[i], text: bankTaskText(bankTasks[i], minutes[i]),
    done: false });
  // Order: body, first goal task, server task, then the rest —
  // the shape members already know, extended.
  const items = [bankItem(0), bankItem(1),
    { kind: 'server', proof: server.proof, text: server.text, done: false },
    ...bankGoals.slice(2).map((_, i) => bankItem(i + 2))];
  const lines = items.map(i => i.text);
  return { date: dateStr, slot: 0, type: 'daily', xp, coins,
    goal, goals, rank, items, lines, taskCount,
    totalMinutes: minutes.reduce((a, m) => a + m, 0),
    partialPay: true, proofNote: QUEST_PROOF_NOTE, done: false,
    text: [...lines, QUEST_PROOF_NOTE].map(l => `${l}.`).join(' ') };
}
export const questsFor = (userId, dateStr, rec = {}) =>
  [questFor(userId, dateStr, rec)];
export const ensureGame = (rec) => {
  const g = (rec.game && typeof rec.game === 'object') ? rec.game
    : (rec.game = {});
  // Partial/legacy records: fill every field, so coins can never
  // become NaN (free perks) and awardCoins never throws.
  if (!Number.isFinite(g.coins)) g.coins = 0;
  if (!Number.isFinite(g.questsDone)) g.questsDone = 0;
  g.goal ??= null;
  if (!Array.isArray(g.goals)) g.goals = [];
  if (!Array.isArray(g.draftGoals)) g.draftGoals = [];
  g.nextGoals ??= null; g.nextGoalsFrom ??= null; g.task ??= '';
  if (!Array.isArray(g.quests)) g.quests = [];
  if (!Array.isArray(g.recentTasks)) g.recentTasks = [];
  if (!Array.isArray(g.usedProofs)) g.usedProofs = [];
  g.guild ??= null;
  if (!g.card || typeof g.card !== 'object') g.card = {};
  if (!g.lastCoinAt || typeof g.lastCoinAt !== 'object') g.lastCoinAt = {};
  return g;
};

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
export function ensureQuests(rec, userId, dateStr, { regenerate = false, grace = false } = {}) {
  const g = ensureGame(rec);
  promoteNextGoals(rec, dateStr);
  if (!Array.isArray(g.recentTasks)) g.recentTasks = [];
  const today = storedQuests(rec).filter(q => q.date === dateStr);
  const current = today.find(q => Array.isArray(q.items));
  // A stored list from an older shape (3 items, or fewer tasks
  // than the picked goals now give) upgrades while nothing is
  // done yet; a part-done list keeps its original items.
  const validItem = (i) => i && typeof i.text === 'string' && i.text &&
    ['progress-photo', 'help-reply', 'progress-reply', 'guild']
      .includes(i.proof);
  const expectedCount = questTaskCount(goalsForDate(rec, dateStr).length);
  const outdated = current && !current.done && itemsDone(current) === 0 &&
    (current.items.length !== expectedCount ||
     !current.items.every(validItem) ||
     !Number.isFinite(current.xp) || !Number.isFinite(current.coins));
  if (current && !outdated &&
      (!regenerate || current.done || itemsDone(current) > 0)) {
    g.quests = [current];
    return g.quests;
  }
  const q = questFor(userId, dateStr, rec);
  // Grace day (first quest ever, or first opened late at
  // night): missing it costs no XP.
  if (grace || !storedQuests(rec).some(x => x.date < dateStr))
    q.noPenalty = true;
  // Record bank tasks as given, so rotation avoids them until
  // their pools are used up. A regenerated list's replaced tasks
  // stay in history, so they cannot come straight back.
  for (const item of q.items) {
    if (item.taskId)
      g.recentTasks = [...g.recentTasks.filter(id => id !== item.taskId),
        item.taskId].slice(-64);
  }
  if (!current && today.length) {
    const doneBefore = today.filter(x => x.done).length;
    q.items.forEach((item, i) => { item.done = i < doneBefore; });
    if (doneBefore >= q.items.length) q.done = true;
  }
  g.quests = [q];
  return g.quests;
}
// Reward split: 70% of the quest reward pays per finished task
// (equal shares), the rest is the completion bonus for finishing
// the whole list. Old stored lists (no partialPay flag) keep the
// old rule: everything on completion.
export function questPaySplit(q) {
  const n = Math.max(1, q?.items?.length || 1);
  if (!q?.partialPay) return { shareXp: 0, shareCoins: 0,
    bonusXp: q?.xp || 0, bonusCoins: q?.coins || 0 };
  const shareXp = Math.floor((q.xp || 0) * 0.7 / n);
  const shareCoins = Math.floor((q.coins || 0) * 0.7 / n);
  return { shareXp, shareCoins,
    bonusXp: (q.xp || 0) - shareXp * n,
    bonusCoins: (q.coins || 0) - shareCoins * n };
}
// Complete the first unfinished item matching the verified proof
// (no proof = first unfinished). Each finished task pays its
// share right away; the last one also pays the completion bonus.
// Quest XP is not limited by the progress-photo level-up rule.
export function completeQuest(rec, dateStr, proof = null, proofKey = null, kind = null) {
  const g = ensureGame(rec);
  const q = storedQuests(rec).find(x => x.date === dateStr &&
    Array.isArray(x.items));
  if (!q) return { ok: false, reason: 'no-quest' };
  if (!Array.isArray(g.usedProofs)) g.usedProofs = [];
  // Same proof twice never counts twice (re-uploaded photo, same
  // help answer reused): the caller passes a content key.
  if (proofKey && g.usedProofs.includes(proofKey))
    return { ok: false, reason: 'duplicate-proof' };
  const split = questPaySplit(q);
  const pay = (item, complete) => {
    const xp = split.shareXp + (complete ? split.bonusXp : 0);
    const coins = split.shareCoins + (complete ? split.bonusCoins : 0);
    item.paidXp = xp; item.paidCoins = coins;
    item.paidBonusXp = complete ? split.bonusXp : 0;
    item.paidBonusCoins = complete ? split.bonusCoins : 0;
    if (complete) { q.bonusXp = split.bonusXp; q.bonusCoins = split.bonusCoins; }
    rec.xp = Math.max(0, rec.xp || 0) + xp;
    g.coins = (g.coins || 0) + coins;
    return { xp, coins };
  };
  const item = q.items.find(i => !i.done && (!proof || i.proof === proof) &&
    (!kind || i.kind === kind));
  if (!item) {
    // All items done but reward never paid (migration/corrupt
    // record): pay what is still owed instead of sticking.
    if (q.items.length && q.items.every(i => i.done) && !q.done) {
      q.done = true; g.questsDone = (g.questsDone || 0) + 1;
      const owedXp = Math.max(0, (q.xp || 0) -
        q.items.reduce((a, i) => a + (i.paidXp || 0), 0));
      const owedCoins = Math.max(0, (q.coins || 0) -
        q.items.reduce((a, i) => a + (i.paidCoins || 0), 0));
      const last = q.items.at(-1);
      last.paidXp = (last.paidXp || 0) + owedXp;
      last.paidCoins = (last.paidCoins || 0) + owedCoins;
      q.bonusXp = split.bonusXp; q.bonusCoins = split.bonusCoins;
      last.paidBonusXp = split.bonusXp;
      last.paidBonusCoins = split.bonusCoins;
      rec.xp = Math.max(0, rec.xp || 0) + owedXp;
      g.coins = (g.coins || 0) + owedCoins;
      return { ok: true, quest: q, item: last, complete: true,
        xp: owedXp, coins: owedCoins, totalXp: q.xp || 0,
        totalCoins: q.coins || 0, doneCount: q.items.length,
        total: q.items.length, remaining: 0,
        level: levelFromXp(rec.xp), rank: rankForLevel(levelFromXp(rec.xp)) };
    }
    return { ok: false,
      reason: q.items.every(i => i.done) ? 'all-done' : 'no-matching-item' };
  }
  item.done = true;
  if (proofKey) {
    item.proofKey = proofKey;
    g.usedProofs = [...g.usedProofs, proofKey].slice(-90);
  }
  const doneCount = itemsDone(q);
  const complete = doneCount === q.items.length;
  if (complete && !q.done) {
    q.done = true; g.questsDone = (g.questsDone || 0) + 1;
  }
  const { xp, coins } = pay(item, complete);
  return { ok: true, quest: q, item, complete, xp, coins,
    totalXp: q.xp || 0, totalCoins: q.coins || 0, doneCount,
    total: q.items.length, remaining: q.items.length - doneCount,
    level: levelFromXp(rec.xp), rank: rankForLevel(levelFromXp(rec.xp)) };
}
// Proof deleted later: un-tick that task and take back exactly
// what it paid (its share, plus the completion bonus if the list
// was finished). Floor 0 — never negative.
export function revokeQuestItem(rec, q, item) {
  const g = ensureGame(rec);
  if (!q || !item || !item.done) return { ok: false };
  let xp = item.paidXp || 0, coins = item.paidCoins || 0;
  if (q.done) {
    if (item.paidXp === undefined) { xp = q.xp || 0; coins = q.coins || 0; }
    else if (!item.paidBonusXp && !item.paidBonusCoins) {
      xp += q.bonusXp || 0; coins += q.bonusCoins || 0;
    }
    q.done = false;
    g.questsDone = Math.max(0, (g.questsDone || 0) - 1);
  }
  item.done = false;
  delete item.proofMsgId; delete item.paidXp; delete item.paidCoins;
  delete item.paidBonusXp; delete item.paidBonusCoins;
  if (item.proofKey && Array.isArray(g.usedProofs))
    g.usedProofs = g.usedProofs.filter(k => k !== item.proofKey);
  delete item.proofKey;
  rec.xp = Math.max(0, (rec.xp || 0) - xp);
  g.coins = Math.max(0, (g.coins || 0) - coins);
  return { ok: true, xp, coins };
}
// Missed days (da, 2026-12-30): offline / no quest done = -20 XP
// for EACH missed day, floor at 0 — XP never goes negative, and
// at the lowest rank it just stays at 0. A day with even one item
// done is not missed; days after it with no quest (offline, or
// the bot was down) still count. penalizedThrough stops the same
// day being charged twice when this runs again.
export function applyPenalty(rec, todayStr) {
  const g = ensureGame(rec);
  const past = storedQuests(rec).filter(q => q.date < todayStr)
    .sort((a, b) => a.date < b.date ? -1 : 1);
  if (!past.length) return { ok: false };
  const last = past[past.length - 1];
  const dayMs = 86_400_000;
  const diff = Math.round((Date.parse(todayStr) - Date.parse(last.date)) / dayMs);
  if (!Number.isFinite(diff) || diff < 1) return { ok: false };
  // Missed span: from the last quest day (if nothing was done
  // that day) or the day after it, up to yesterday.
  let missed = (itemsDone(last) > 0 || last.noPenalty) ? diff - 1 : diff;
  // Days already charged in an earlier run are not charged again.
  if (g.penalizedThrough && g.penalizedThrough >= last.date) {
    const charged = Math.round(
      (Date.parse(g.penalizedThrough) - Date.parse(last.date)) / dayMs) + 1;
    missed = Math.max(0, missed - (itemsDone(last) > 0 ? charged - 1 : charged));
  }
  const yesterday = new Date(Date.parse(todayStr) - dayMs)
    .toISOString().slice(0, 10);
  past.forEach(q => { q.penalized = true; });
  if (missed <= 0) { g.penalizedThrough = yesterday; return { ok: false }; }
  const before = Math.max(0, rec.xp || 0);
  rec.xp = Math.max(0, before - 20 * missed);
  g.penalizedThrough = yesterday;
  // Remember the charge so a midnight-grace proof for the last
  // missed day can refund exactly that day (audit 96).
  g.lastPenalty = { through: yesterday, days: missed,
    xp: before - rec.xp, refundedFor: null };
  return { ok: true, xp: rec.xp - before, missedDays: missed,
    missedDate: last.date };
}

// Midnight-grace refund: proof that lands in the grace window
// for a day already charged the -20 penalty gets that day back,
// once. Only the most recent charge can be refunded, and only
// for its last day (the grace day is always yesterday).
export function refundGracePenalty(rec, graceDate) {
  const g = ensureGame(rec);
  const p = g.lastPenalty;
  if (!p || p.through !== graceDate || p.refundedFor === graceDate)
    return { ok: false };
  const amount = Math.min(20, p.xp || 0);
  if (!amount) return { ok: false };
  p.refundedFor = graceDate;
  rec.xp = Math.max(0, rec.xp || 0) + amount;
  return { ok: true, xp: amount };
}

// Coins from bump/vote, cooldown so spam cannot farm them.
export const COIN_REWARDS = { bump: { coins: 10, cooldownMs: 2 * 3600e3 },
  vote: { coins: 15, cooldownMs: 12 * 3600e3 } };
export const coinReadyInMs = (rec, kind, now = Date.now()) => {
  const r = COIN_REWARDS[kind]; if (!r) return 0;
  const last = rec?.game?.lastCoinAt?.[kind] || 0;
  return Math.max(0, r.cooldownMs - (now - last));
};
export function awardCoins(rec, kind, now = Date.now()) {
  const r = COIN_REWARDS[kind]; if (!r) return { ok: false, reason: 'unknown' };
  const g = ensureGame(rec);
  if (g.lastCoinAt[kind] && now - g.lastCoinAt[kind] < r.cooldownMs)
    return { ok: false, reason: 'cooldown',
      retryAfterMs: r.cooldownMs - (now - g.lastCoinAt[kind]) };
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
  { id: 'prestige', icon: '★', name: 'Prestige star', price: 500, repeatable: true, use: 'A prestige star on your hunter card (repeatable)' },
];
// Bio limit = what fits the card's two lines whole (da audit):
// a longer bio was accepted then cut with an ellipsis.
export const PERK_LIMITS = { bio: 50, title: 40, colour: 7, ring: 7, photo: 500, prestige: 10 };
const cardOf = (rec) => {
  const g = ensureGame(rec);
  if (!g.card || typeof g.card !== 'object') g.card = {};
  return g.card;
};
// Owned is its own list: removing a perk's value from the card
// must not un-own it (re-buying would charge again). Legacy
// records migrate from existing card keys.
export const ownedPerkIds = (rec) => {
  const g = rec?.game || {};
  const ids = new Set(Array.isArray(g.ownedPerks) ? g.ownedPerks : []);
  for (const p of SHOP)
    if (g.card && Object.hasOwn(g.card, p.id)) ids.add(p.id);
  return [...ids];
};
export const ownedPerks = (rec) => {
  const ids = ownedPerkIds(rec);
  return SHOP.filter(p => ids.includes(p.id));
};
const markOwned = (rec, perkId) => {
  const g = ensureGame(rec);
  g.ownedPerks = [...new Set([...ownedPerkIds(rec), perkId])];
};
export const perkValueText = (rec, perkId) => {
  const v = rec?.game?.card?.[perkId];
  if (v === undefined || v === null) return '';
  return (perkId === 'colour' || perkId === 'ring')
    ? `#${Number(v).toString(16).padStart(6, '0')}` : String(v);
};
// Obvious abuse/slurs never go on a card or guild name. Small
// list on purpose: staff judgement handles the rest.
const ABUSE_RE = /\b(fuck|shit|bitch|bastard|asshole|dick|pussy|whore|slut|nigger|nigga|faggot|retard|rape|porn|sex|nude|kill yourself|kys)\b/i;
export const abusiveText = (t) => ABUSE_RE.test(
  String(t || '').replace(/[@4]/g, 'a').replace(/0/g, 'o')
    .replace(/1/g, 'i').replace(/\$/g, 's'));
// Validate + normalise one perk value. Returns {ok, value} with
// colour/ring stored as a number, the rest as clean text.
export function validatePerkValue(perkId, value) {
  const perk = SHOP.find(p => p.id === perkId);
  if (!perk) return { ok: false, reason: 'unknown-perk' };
  const raw = String(value || '').trim();
  if (!raw) return { ok: false, reason: 'empty-value' };
  // Never silently cut a bio/title/photo link: over the limit is
  // an error the member can fix, not a half-saved value.
  if (raw.length > PERK_LIMITS[perkId])
    return { ok: false, reason: 'too-long', limit: PERK_LIMITS[perkId] };
  const v = raw;
  if (perkId === 'prestige') return { ok: true, perk, value: 'star' };
  if (perkId === 'photo') {
    let url;
    try { url = new URL(v); } catch { return { ok: false, reason: 'photo-must-be-https' }; }
    if (url.protocol !== 'https:' || /\s/.test(v) ||
        /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[)/i
          .test(url.hostname))
      return { ok: false, reason: 'photo-must-be-https' };
    // Discord attachment links are signed and expire within about
    // a day — the card photo would silently break. Permanent
    // image links only.
    if (/(^|\.)discordapp\.(com|net)$|(^|\.)discordcdn\.net$/i
        .test(url.hostname))
      return { ok: false, reason: 'photo-link-expires' };
    return { ok: true, perk, value: v };
  }
  if (perkId === 'colour' || perkId === 'ring') {
    if (!/^#?[0-9a-f]{6}$/i.test(v)) return { ok: false, reason: 'colour-must-be-hex' };
    const n = parseInt(v.replace('#', ''), 16);
    // Near-black text vanishes on the dark card.
    const lum = 0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) +
      0.0722 * (n & 255);
    if (lum < 60) return { ok: false, reason: 'colour-too-dark' };
    return { ok: true, perk, value: n };
  }
  // Bio/title: one clean line, no mentions/links on the card.
  const text = v.replace(/\s+/g, ' ')
    .replace(/<@[!&]?\d+>/g, '').replace(/@(everyone|here)\b/g, '').trim();
  if (!text) return { ok: false, reason: 'empty-value' };
  // No links, no pretending to be staff on the card.
  if (/https?:\/\/|www\.|discord\.gg/i.test(text) ||
      /\b(admin|administrator|owner|moderator|mod|staff|founder)\b/i
        .test(text) || abusiveText(text))
    return { ok: false, reason: 'not-allowed-text' };
  return { ok: true, perk, value: text };
}
// Free change of an owned perk (/profile edit). Never charges.
export function setPerkValue(rec, perkId, value) {
  const card = cardOf(rec);
  if (!ownedPerkIds(rec).includes(perkId))
    return { ok: false, reason: 'not-owned' };
  if (perkId === 'prestige')
    return { ok: false, reason: 'not-editable' };
  // Empty edit removes the perk from the card (still owned, can
  // set a new value later for free).
  if (!String(value || '').trim()) {
    delete card[perkId];
    return { ok: true, perk: SHOP.find(p => p.id === perkId),
      balance: ensureGame(rec).coins, charged: 0, removed: true };
  }
  const r = validatePerkValue(perkId, value);
  if (!r.ok) return r;
  card[perkId] = r.value; markOwned(rec, perkId);
  return { ok: true, perk: r.perk, balance: ensureGame(rec).coins, charged: 0 };
}
export function buyPerk(rec, perkId, value) {
  const perk = SHOP.find(p => p.id === perkId);
  if (!perk) return { ok: false, reason: 'unknown-perk' };
  const g = ensureGame(rec);
  // Prestige is the repeatable coin sink: every purchase adds
  // a star, so coins stay useful after every perk is owned.
  if (perk.repeatable) {
    if (g.coins < perk.price)
      return { ok: false, reason: 'not-enough', price: perk.price, balance: g.coins };
    g.coins -= perk.price;
    const card = cardOf(rec);
    card.prestige = (Number(card.prestige) || 0) + 1;
    markOwned(rec, perkId);
    return { ok: true, perk, balance: g.coins, charged: perk.price,
      prestige: card.prestige };
  }
  // Already owned: buying again is just a free edit, never a
  // second charge for the same perk.
  if (ownedPerkIds(rec).includes(perkId)) {
    const r = setPerkValue(rec, perkId, value);
    return r.ok ? { ...r, alreadyOwned: true } : r;
  }
  const r = validatePerkValue(perkId, value);
  if (!r.ok) return r;
  if (g.coins < perk.price) return { ok: false, reason: 'not-enough', price: perk.price, balance: g.coins };
  g.coins -= perk.price;
  cardOf(rec)[perkId] = r.value; markOwned(rec, perkId);
  return { ok: true, perk, balance: g.coins, charged: perk.price };
}

// Guilds live in db.guilds: { nameLower: {name, leader, members:[],
// waitlist:[], joinedXp:{id:xpAtJoin}, createdAt} }
// Max 5 members per guild (da, 2026-12-30). Guilds already
// over 5 keep their members; no new joins until under cap.
export const GUILD_MAX = 5;
export const guildNameOk = (n) => /^[\p{L}\p{N}][\p{L}\p{N} -]{1,23}$/u
  .test(String(n || '').trim()) && !abusiveText(n);
// Lookalike names (0/o, 1/l, rn/m, spacing) cannot shadow an
// existing guild.
export const guildNameKey = (n) => String(n || '').toLowerCase()
  .replace(/0/g, 'o').replace(/[1|]/g, 'l').replace(/rn/g, 'm')
  .replace(/[^a-z0-9]/g, '');
const guildKeyTaken = (db, name, exceptKey = null) => {
  const key = guildNameKey(name);
  return Object.entries(db.guilds || {}).some(([k, g]) =>
    k !== exceptKey && guildNameKey(g.name) === key);
};
const snapshotJoin = (guild, userId, rec) => {
  guild.joinedXp ??= {};
  guild.joinedXp[userId] = rec?.xp || 0;
  guild.joinedQuests ??= {};
  guild.joinedQuests[userId] = rec?.game?.questsDone || 0;
};
export function createGuild(db, userId, name, rec) {
  const g = ensureGame(rec);
  if (g.guild) return { ok: false, reason: 'already-in-other',
    current: db.guilds?.[g.guild]?.name || g.guild };
  if (!guildNameOk(name)) return { ok: false, reason: 'bad-name' };
  db.guilds ??= {};
  const key = name.trim().toLowerCase();
  if (db.guilds[key] || guildKeyTaken(db, name))
    return { ok: false, reason: 'name-taken' };
  db.guilds[key] = { name: name.trim(), leader: userId,
    members: [userId], waitlist: [], createdAt: Date.now() };
  snapshotJoin(db.guilds[key], userId, rec);
  g.guild = key;
  return { ok: true, guild: db.guilds[key] };
}
export function joinGuild(db, userId, name, rec) {
  const g = ensureGame(rec);
  const guild = db.guilds?.[String(name || '').trim().toLowerCase()];
  // One guild at a time (da, 2026-12-30): no silent switching —
  // leave the current guild first, then join the next one.
  if (g.guild) {
    const current = db.guilds?.[g.guild]?.name || g.guild;
    if (guild && g.guild === guild.name.toLowerCase())
      return { ok: false, reason: 'already-in-that', guild, current };
    return { ok: false, reason: 'already-in-other', guild, current };
  }
  if (!guild) return { ok: false, reason: 'not-found' };
  guild.waitlist ??= [];
  if (guild.members.length >= GUILD_MAX) {
    if (!guild.waitlist.includes(userId)) guild.waitlist.push(userId);
    return { ok: false, reason: 'full', waitlisted: true,
      position: guild.waitlist.indexOf(userId) + 1, guild };
  }
  guild.waitlist = guild.waitlist.filter(m => m !== userId);
  guild.members.push(userId); g.guild = guild.name.toLowerCase();
  snapshotJoin(guild, userId, rec);
  return { ok: true, guild };
}
// Promote waitlisted members into freed seats (skips anyone who
// joined another guild meanwhile).
function promoteWaitlist(db, guild) {
  guild.waitlist ??= [];
  const promoted = [];
  while (guild.members.length < GUILD_MAX && guild.waitlist.length) {
    const next = guild.waitlist.shift();
    const rec = db.users?.[next];
    if (!rec || rec.game?.guild) continue;
    guild.members.push(next);
    ensureGame(rec).guild = guild.name.toLowerCase();
    snapshotJoin(guild, next, rec);
    promoted.push(next);
  }
  return promoted;
}
export function leaveGuild(db, userId, rec) {
  const g = ensureGame(rec);
  const guild = g.guild && db.guilds?.[g.guild];
  if (!guild) { g.guild = null; return { ok: false, reason: 'not-in-guild' }; }
  guild.members = guild.members.filter(m => m !== userId);
  const name = guild.name, key = g.guild;
  g.guild = null;
  if (!guild.members.length) delete db.guilds[key];
  else {
    if (guild.leader === userId) guild.leader = guild.members[0];
    promoteWaitlist(db, guild);
  }
  return { ok: true, name };
}
const leaderGuild = (db, userId, rec) => {
  const g = ensureGame(rec);
  const guild = g.guild && db.guilds?.[g.guild];
  if (!guild) return { error: 'not-in-guild' };
  if (guild.leader !== userId)
    return { error: 'leader-only', guildName: guild.name };
  return { guild, key: g.guild };
};
export function renameGuild(db, userId, name, rec) {
  const { guild, key, error, guildName } = leaderGuild(db, userId, rec);
  if (error) return { ok: false, reason: error, guildName };
  if (!guildNameOk(name)) return { ok: false, reason: 'bad-name' };
  const newKey = name.trim().toLowerCase();
  if (newKey !== key && (db.guilds[newKey] ||
      guildKeyTaken(db, name, key)))
    return { ok: false, reason: 'name-taken' };
  delete db.guilds[key];
  guild.name = name.trim();
  db.guilds[newKey] = guild;
  for (const id of guild.members)
    if (db.users?.[id]?.game) db.users[id].game.guild = newKey;
  ensureGame(rec).guild = newKey;
  return { ok: true, guild };
}
export function deleteGuild(db, userId, rec) {
  const { guild, key, error, guildName } = leaderGuild(db, userId, rec);
  if (error) return { ok: false, reason: error, guildName };
  for (const id of guild.members)
    if (db.users?.[id]?.game) db.users[id].game.guild = null;
  delete db.guilds[key];
  ensureGame(rec).guild = null;
  return { ok: true, name: guild.name };
}
export function kickGuildMember(db, userId, targetId, rec) {
  const { guild, error, guildName } = leaderGuild(db, userId, rec);
  if (error) return { ok: false, reason: error, guildName };
  if (targetId === userId) return { ok: false, reason: 'cannot-kick-self' };
  if (!guild.members.includes(targetId))
    return { ok: false, reason: 'not-member', guild };
  guild.members = guild.members.filter(m => m !== targetId);
  if (db.users?.[targetId]?.game) db.users[targetId].game.guild = null;
  promoteWaitlist(db, guild);
  return { ok: true, guild };
}
export function transferGuild(db, userId, targetId, rec) {
  const { guild, error, guildName } = leaderGuild(db, userId, rec);
  if (error) return { ok: false, reason: error, guildName };
  if (targetId === userId)
    return { ok: false, reason: 'cannot-transfer-self', guild };
  if (!guild.members.includes(targetId))
    return { ok: false, reason: 'not-member', guild };
  guild.leader = targetId;
  return { ok: true, guild };
}
// Invite guards (da, 2026-12-30): plain reasons the module
// turns into clear member messages. Invite records live in
// db.guildInvites: {id: {guildKey, guildName, inviterId,
// inviteeId, createdAt, status}}.
export const GUILD_INVITE_TTL_MS = 7 * 86_400_000;
export function guildInviteBlock(db, guild, targetId) {
  if (!guild) return { reason: 'not-in-guild' };
  if (guild.members.includes(targetId))
    return { reason: 'already-in-that', guild };
  const otherKey = db.users?.[targetId]?.game?.guild;
  if (otherKey) return { reason: 'already-in-other', guild,
    current: db.guilds?.[otherKey]?.name || otherKey };
  if (guild.members.length >= GUILD_MAX)
    return { reason: 'full', guild };
  return null;
}
export function guildInviteState(db, invite, userId, rec,
    now = Date.now()) {
  if (!invite) return { reason: 'invite-not-found' };
  if (invite.inviteeId !== userId)
    return { reason: 'not-invitee', invite };
  if (invite.status === 'accepted')
    return { reason: 'invite-accepted', invite };
  if (invite.status === 'declined')
    return { reason: 'invite-declined', invite };
  if (now - (invite.createdAt || 0) > GUILD_INVITE_TTL_MS)
    return { reason: 'invite-expired', invite };
  const guild = db.guilds?.[invite.guildKey];
  if (!guild) return { reason: 'guild-gone', invite };
  const g = ensureGame(rec);
  if (g.guild === invite.guildKey)
    return { reason: 'already-in-that', invite, guild };
  if (g.guild) return { reason: 'already-in-other', invite, guild,
    current: db.guilds?.[g.guild]?.name || g.guild };
  return { ok: true, invite, guild };
}
// Guild XP counts what members earned WHILE in the guild, so a
// high-XP member joining does not inflate the score. Legacy
// members without a snapshot count quests only.
export const guildXp = (db, guild) =>
  (guild?.members || []).reduce((a, id) => {
    const rec = db.users[id];
    if (!rec) return a;
    const xpPart = guild.joinedXp && id in guild.joinedXp
      ? Math.max(0, (rec.xp || 0) - guild.joinedXp[id]) : 0;
    const questPart = guild.joinedQuests && id in guild.joinedQuests
      ? Math.max(0, (rec.game?.questsDone || 0) -
          guild.joinedQuests[id]) * 10
      : (rec.game?.questsDone || 0) * 10;
    return a + xpPart + questPart;
  }, 0);
export const guildLeaderboard = (db) =>
  Object.values(db.guilds || {})
    .map(guild => ({ guild, xp: guildXp(db, guild),
      members: guild.members.length }))
    .sort((a, b) => b.xp - a.xp || b.members - a.members ||
      a.guild.name.localeCompare(b.guild.name));

// Anti-cheat proof checks (pure parts). Real words only:
// repeated filler ("a a a a...") and link/emoji spam never
// count as a help answer or a progress reply.
const realWords = (text, words) => {
  const list = text !== undefined
    ? String(text).toLowerCase()
        .replace(/https?:\/\/\S+/g, ' ')
        .replace(/[^\p{L}\p{N} ]/gu, ' ')
        .split(/\s+/).filter(w => w.length >= 2)
    : Array.from({ length: words || 0 }, (_, i) => `w${i}`);
  return list;
};
export const helpProofOk = ({ words, text, isOwnPost }) => {
  if (isOwnPost) return false;
  const list = realWords(text, words);
  const unique = new Set(list).size;
  return unique >= 8 && unique / Math.max(1, list.length) >= 0.6;
};
export const replyProofOk = ({ repliedAuthorId, userId, words = 99, text }) => {
  if (!repliedAuthorId || repliedAuthorId === userId) return false;
  const list = realWords(text, words);
  return new Set(list).size >= 4;
};
export const focusProofOk = (minutes) => minutes >= 25;
