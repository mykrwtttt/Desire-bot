// Guided game system — pure logic (no discord.js, tests stay light).
// Solo Leveling style, clear words: personalized daily quest from the
// member's locked onboarding goals, slow ranks, XP only. No coins,
// no shop/perks/prestige, no guilds (removed 2026-12-31, da).
import { buildQuestBank, pickBankTask, bankTaskText,
  taskFloorMinutes } from './questBank.js';

// Many ranks, slow climb, NO levels (da, 2026-12-31): rank is
// decided directly by total XP. Thresholds are the old rank
// unlock points converted to XP, so nobody gains/loses rank.
// Role name = `rank ${name}` (existing role only; bot never creates it).
export const RANKS = [
  [0, 'E'], [1150, 'D'], [7030, 'C'], [33925, 'B'],
  [126825, 'A'], [386080, 'S'], [1192550, 'SS'],
];
export const rankForXp = (xp) =>
  [...RANKS].reverse().find(([at]) => (xp || 0) >= at)?.[1] || 'E';
// Progress toward the next rank, for the hunter card XP bar.
export function rankProgress(xp) {
  const total = Math.max(0, Math.floor(xp || 0));
  const i = RANKS.findIndex(([, r]) => r === rankForXp(total));
  const [currentAt, rank] = RANKS[i];
  const next = RANKS[i + 1] || null;
  return { rank, xp: total, currentAt,
    nextRank: next?.[1] || null, nextAt: next?.[0] ?? total,
    neededForNext: next ? next[0] - total : 0,
    pct: next ? Math.max(0, Math.min(100,
      Math.round((total - currentAt) / (next[0] - currentAt) * 100))) : 100 };
}
export const rankLabel = (rank) => rank || 'E';
// Nickname shows rank in brackets: name [E Rank] — bot sets it,
// members cannot. The server owner's nickname cannot be edited
// by any bot (audit 54), so their rank shows on their card,
// leaderboard row and profile instead.
export const nicknameWithRank = (name, rank) => {
  const base = String(name || 'member')
    .replace(/^\[[^\]]+ Rank\]\s*/, '').replace(/\s*\[[^\]]+ Rank\]$/, '').trim() || 'member';
  const suffix = ` [${rankLabel(rank)} Rank]`;
  // Discord nicknames cap at 32 chars: trim the NAME, never the
  // rank suffix (a sliced "[SS Ra" reads broken and loses rank).
  return base.slice(0, Math.max(1, 32 - suffix.length)).trimEnd() + suffix;
};
export const rankRoleName = (rank) => `rank ${rank}`;
export const nextRank = (xp) => RANKS.find(([at]) => at > (xp || 0)) || null;

// The only 8 goals (da, 2026-12-31) — same list in onboarding,
// roles and the bot. Old 16-goal records migrate via
// LEGACY_GOAL_MAP below.
export const GOALS = ['study', 'workout', 'business', 'coding',
  'reading', 'habits', 'language', 'art'];
export const goalLabel = (id) => id ? id[0].toUpperCase() + id.slice(1) : '';
export const GOAL_LABELS = Object.fromEntries(GOALS.map(g => [g, goalLabel(g)]));
// Staff quest-change cap: all 8 goals at most (quest scaling
// tops out at 8 tasks).
export const MAX_LOCKED_GOALS = 8;

// Onboarding role -> goal mapping by role-name keywords/synonyms.
// A role may map to more than one goal ("Study & Coding").
// Matching is whole-word/phrase on the normalised name, so "art"
// never matches inside "smart" and "read" never inside "already".
export const GOAL_KEYWORDS = {
  study: ['study', 'studying', 'studies', 'school', 'academics',
    'academic', 'homework', 'learning', 'learn', 'scholar',
    'exam', 'exams', 'boards', 'board exam', 'jee', 'neet',
    'test prep', 'competitive exam', 'upsc', 'chess'],
  workout: ['workout', 'workouts', 'fitness', 'gym', 'exercise',
    'body', 'physique', 'muscle', 'muscles', 'calisthenics',
    'strength training', 'body training', 'weightlifting',
    'lifting', 'cardio', 'running', 'runner', 'athlete',
    'sports', 'sport'],
  business: ['business', 'entrepreneur', 'entrepreneurship',
    'startup', 'marketing', 'sales', 'money', 'finance',
    'financial', 'investing', 'investment', 'investor',
    'saving', 'savings', 'budget', 'budgeting', 'trading'],
  coding: ['coding', 'code', 'programming', 'programmer',
    'developer', 'software', 'python', 'javascript', 'web dev',
    'dev'],
  reading: ['reading', 'read', 'reader', 'books', 'book',
    'writing', 'writer', 'write', 'poetry', 'poet', 'author',
    'storytelling'],
  habits: ['habit', 'habits', 'routine', 'routines',
    'discipline', 'disciplined', 'self discipline', 'willpower',
    'consistency', 'consistent', 'focus', 'focused',
    'mindfulness', 'mindful', 'meditation', 'meditate',
    'mental health', 'calm', 'journaling', 'yoga', 'breathwork'],
  language: ['language', 'languages', 'vocabulary', 'english',
    'hindi', 'spanish', 'french', 'german', 'japanese', 'korean',
    'speaking'],
  art: ['art', 'artist', 'drawing', 'draw', 'sketching', 'sketch',
    'painting', 'paint', 'design', 'illustration', 'music',
    'musical', 'instrument', 'guitar', 'piano', 'singing',
    'singer', 'violin', 'drums'],
};
const normWords = (name) => ` ${String(name || '').toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ').trim()} `;
export function goalsForRoleName(name) {
  const hay = normWords(name);
  if (hay.trim().length < 2) return [];
  const matched = GOALS.filter(g => GOAL_KEYWORDS[g]
    .some(k => hay.includes(` ${k} `)));
  // "Language learning" is the language goal, not study too —
  // unless the name also says study/school outright.
  if (matched.includes('language') && matched.includes('study') &&
      !/ (study|studying|studies|school|academics|academic|homework) /
        .test(hay))
    return matched.filter(g => g !== 'study');
  return matched;
}
export const goalsFromRoleNames = (names) => cleanGoals(
  (names || []).flatMap(n => goalsForRoleName(n)));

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
// a DO THIS list of real tasks — a workout item, tasks from the
// member's locked goals, and one server-activity item. More
// locked goals = more tasks (4 up to 8), so every goal gets its
// turn fast instead of rotating for a week; past 6 goals the list
// stays at 8 and the goal window rotates daily.
// Total load is capped by rank (budget below): more tasks means
// each task is shorter, never an impossible day — SS whole quest
// is about 6 hours across all tasks, not 6 hours per task.
// Proof is NOT a list task: it is a small note under the list.
// Reward is XP only and grows with list size (+50 XP at 4 tasks,
// +10 XP per extra task). 70% pays per finished task, the rest
// is a completion bonus for the whole list, so partial progress
// still counts but finishing pays best. Items are tracked
// internally; each bank task needs its own proof photo in
// ﹒progress, the server item its own verified action. No item
// can pay twice, one action completes at most one item.
export const QUEST_DAILY_CAP = 1;
export const QUEST_XP = 50;
export const QUEST_MAX_TASKS = 8;
export const questTaskCount = (goalCount) =>
  Math.min(QUEST_MAX_TASKS, Math.max(4, (goalCount || 1) + 2));
export const questReward = (taskCount) => ({
  xp: QUEST_XP + Math.max(0, taskCount - 4) * 10,
});
// Whole-quest minutes budget by rank, split across bank tasks
// weighted by kind (deep work gets the biggest share). Raised
// modestly 2026-12-31 (da) so no task is tiny: goal/workout
// tasks floor at 30 minutes, habits at 20. A normal 4-task E
// quest lands around 2 hours of bank tasks; SS is unchanged.
export const QUEST_LOAD_BUDGET = { E: 120, D: 150, C: 180, B: 230,
  A: 260, S: 310, SS: 360 };
const KIND_WEIGHT = { deep: 2, workout: 1, light: 0.7 };
// Plain-words explanation members see with the quest (da,
// 2026-12-31): how a task ticks and where the bonus comes from.
export const QUEST_PROOF_NOTE =
  'How it works: do each task, then post one proof photo for ' +
  'each photo task in ﹒progress. If the photo matches the task, ' +
  'it ticks and you get XP. Help and focus tasks tick by ' +
  'themselves when you do them. Finish every task for the ' +
  'bonus — no proof, no XP';
// Universal light area: fits every goal, load still scales.
export const EXTRA_GOALS = ['habits'];
// Server-activity items rotate by day; proof is an action the bot
// can verify: a real help answer, 25 minutes in focus, or a
// proof photo in ﹒progress (photo verdict kind='server' ticks
// it). The old "reply in ﹒progress" item was impossible —
// ﹒progress is photo/video-only and messages there are deleted
// (da, 2026-12-31).
export const SERVER_ITEMS = [
  { id: 'help', proof: 'help-reply',
    text: 'Help one person in ﹒help — write a real answer, not one word' },
  { id: 'focus', proof: 'focus-25',
    text: 'Spend 25 minutes in ﹒focus voice — stay the full time, no leaving early' },
  { id: 'plan', proof: 'progress-photo',
    text: "Write today's top 3 tasks on paper, tick each one as you finish it, and post a photo of the finished list in ﹒progress" },
];
const seedOf = (userId, dateStr) =>
  [...`${userId}:${dateStr}`].reduce((a, c) => a + c.charCodeAt(0), 0);

// Locked goals (da, 2026-12-31): goals come from the roles a
// member picked in onboarding and are then LOCKED — members
// cannot change them; only staff can, with /quest-change (which
// also syncs the roles). State on rec.game:
//   lockedGoals — the locked set today's quest is made from
//   goals       — mirror of lockedGoals (older records/cards)
//   goal        — legacy mirror of goals[0]
// Old draft/next-goal fields may still sit in the DB; nothing
// reads them any more.
// Pre-8-goal records (da cut 16 goals to 8, 2026-12-31) migrate
// onto the closest kept goal, deduped. XP/streak/history are
// never touched by this.
export const LEGACY_GOAL_MAP = {
  body: 'workout', fitness: 'workout', exam: 'study',
  chess: 'study', discipline: 'habits', mindfulness: 'habits',
  money: 'business', music: 'art', writing: 'reading',
};
export const migrateGoal = (g) => LEGACY_GOAL_MAP[g] || g;
export const cleanGoals = (list) => GOALS.filter(g =>
  Array.isArray(list) && list.map(migrateGoal).includes(g));
export const lockedGoals = (rec) => cleanGoals(rec?.game?.lockedGoals);
// The active set: locked goals first, then the pre-lock mirror
// fields so existing members keep their quest until first lock.
export const activeGoals = (rec) => {
  const locked = lockedGoals(rec);
  if (locked.length) return locked;
  const goals = cleanGoals(rec?.game?.goals);
  if (goals.length) return goals;
  const legacy = migrateGoal(rec?.game?.goal);
  return GOALS.includes(legacy) ? [legacy] : [];
};
// The set a quest for dateStr is made from (pure read).
export function goalsForDate(rec, dateStr) {
  const active = activeGoals(rec);
  return active.length ? active : ['habits'];
}
// Lock a goal set (onboarding resolution or staff /quest-change).
// Mirrors stay in sync so every reader sees the same set.
export function lockGoals(rec, goals) {
  const g = ensureGame(rec);
  const clean = cleanGoals(goals);
  if (!clean.length) return null;
  g.lockedGoals = clean;
  g.goals = clean;
  g.goal = clean[0];
  return clean;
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
  const rank = rankForXp(rec.xp || 0);
  const recent = rec.game?.recentTasks;
  const taskCount = questTaskCount(goals.length);
  const { xp } = questReward(taskCount);
  // Workout always on the list, and never takes a second slot
  // when it is already a locked goal.
  const workoutGoal = 'workout';
  const pool = goals.filter(g => g !== workoutGoal);
  // Bank slots besides workout + server. The locked goals fill
  // them first, as a daily rotating window, so with many goals
  // every goal gets its turn within a couple of days; with few
  // goals the universal habits area fills the gap — except when
  // only habits was locked, where a second habits task respects
  // the choice instead of forcing another area on them.
  const otherSlots = taskCount - 2;
  const dayNum = Math.floor(Date.parse(dateStr) / 86_400_000);
  // Window jumps by its own size each day, so consecutive days
  // cover new goals: even all 8 locked goals appear within
  // about 2 days.
  const at = pool.length
    ? (((dayNum * otherSlots) % pool.length) + pool.length) % pool.length : 0;
  const rotated = pool.map((_, i) => pool[(at + i) % pool.length]);
  const otherGoals = rotated.slice(0, otherSlots);
  const extraHash = [...`${userId}:${dateStr}:extra`]
    .reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const fillers = EXTRA_GOALS.filter(g =>
    g !== workoutGoal && !otherGoals.includes(g));
  while (otherGoals.length < otherSlots) {
    const onlyLight = pool.length === 1 && pool[0] === 'habits';
    if (fillers.length && !onlyLight &&
        !(pool.length === 0 && otherGoals.length >= 1))
      otherGoals.push(fillers[extraHash % fillers.length]);
    else otherGoals.push(pool[0] || workoutGoal);
    // A filler is used at most once; repeats come from the
    // member's own locked area.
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
  const bankGoals = [workoutGoal, ...otherGoals];
  const bankTasks = bankGoals.map((g, i) => pick(g, i * 7));
  // Load balance: split the rank budget by kind weight, rounded
  // to 10 minutes, floored at 30 (habits 20) so no task is tiny,
  // never above the task's own rank load. More tasks = shorter
  // tasks, total stays human.
  const budget = QUEST_LOAD_BUDGET[rank] || QUEST_LOAD_BUDGET.E;
  const seenKind = new Set();
  const weights = bankTasks.map((t, i) => {
    const w = KIND_WEIGHT[t.kind] || 1;
    // A repeat-area second task carries half weight, so two
    // workout sessions never stack into an unsafe day.
    const repeat = seenKind.has(bankGoals[i]);
    seenKind.add(bankGoals[i]);
    return repeat ? w / 2 : w;
  });
  const wSum = weights.reduce((a, w) => a + w, 0);
  const minutes = bankTasks.map((t, i) => Math.min(t.minutes,
    Math.max(taskFloorMinutes(t.kind),
      Math.round(budget * weights[i] / wSum / 10) * 10)));
  const server = SERVER_ITEMS[seed % SERVER_ITEMS.length];
  const bankItem = (i) => ({ kind: bankGoals[i],
    proof: 'progress-photo', taskId: bankTasks[i].id,
    minutes: minutes[i], text: bankTaskText(bankTasks[i], minutes[i]),
    done: false });
  // Order: workout, first goal task, server task, then the rest —
  // the shape members already know, extended.
  const items = [bankItem(0), bankItem(1),
    { kind: 'server', proof: server.proof, text: server.text, done: false },
    ...bankGoals.slice(2).map((_, i) => bankItem(i + 2))];
  const lines = items.map(i => i.text);
  return { date: dateStr, slot: 0, type: 'daily', xp,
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
  // Partial/legacy records: fill the fields the game still uses.
  // XP, streak, quests and goals are never wiped; old coin/guild/
  // card fields may remain in the DB but nothing reads them.
  if (!Number.isFinite(g.questsDone)) g.questsDone = 0;
  g.goal ??= null;
  if (!Array.isArray(g.goals)) g.goals = [];
  if (!Array.isArray(g.lockedGoals)) g.lockedGoals = [];
  // 16-goal -> 8-goal migration, in place, deduped (2026-12-31).
  g.lockedGoals = cleanGoals(g.lockedGoals);
  g.goals = cleanGoals(g.goals);
  if (g.goal) g.goal = migrateGoal(g.goal);
  g.task ??= '';
  if (!Array.isArray(g.quests)) g.quests = [];
  if (!Array.isArray(g.recentTasks)) g.recentTasks = [];
  // Recent-task ids carry the goal name; remap old goals so
  // rotation still avoids yesterday's task after migration.
  g.recentTasks = [...new Set(g.recentTasks.map(id => {
    const [goal, ...rest] = String(id).split(':');
    return [migrateGoal(goal), ...rest].join(':');
  }))];
  if (!Array.isArray(g.usedProofs)) g.usedProofs = [];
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
// Today's one quest list. Locked goals only change through staff /quest-change; an
// untouched list rebuilds from new goals, a started one does not.
// Old-format stored quests (the 4-card system)
// convert: items already done under it stay done, and a fully
// done old day stays done with no second reward.
export function ensureQuests(rec, userId, dateStr, { regenerate = false, grace = false } = {}) {
  const g = ensureGame(rec);
  if (!Array.isArray(g.recentTasks)) g.recentTasks = [];
  const today = storedQuests(rec).filter(q => q.date === dateStr);
  const current = today.find(q => Array.isArray(q.items));
  // A stored list from an older shape (3 items, or fewer tasks
  // than the picked goals now give) upgrades while nothing is
  // done yet; a part-done list keeps its original items.
  // 'progress-reply' stays valid only so a part-done list issued
  // before 2026-12-31 keeps its items; no new quest uses it.
  const validItem = (i) => i && typeof i.text === 'string' && i.text &&
    ['progress-photo', 'help-reply', 'progress-reply', 'focus-25']
      .includes(i.proof);
  const expectedCount = questTaskCount(goalsForDate(rec, dateStr).length);
  // Staff changed the locked goals before anything was done:
  // today's untouched list is rebuilt from the new goals. Once
  // an item is done the list is kept and new goals start
  // tomorrow (quest-change rule, da 2026-12-31).
  const goalsChanged = current &&
    cleanGoals(current.goals).join() !== activeGoals(rec).join() &&
    activeGoals(rec).length > 0;
  // Untouched list issued under the old 16 goals rebuilds from
  // the migrated 8; a started list keeps its items (below).
  const legacyQuest = current && (
    (Array.isArray(current.goals) &&
      current.goals.some(g => LEGACY_GOAL_MAP[g])) ||
    current.items?.some(i => LEGACY_GOAL_MAP[i.kind]));
  // An untouched list issued with a broken task (the impossible
  // progress-reply item, or an unprovable phone rule — removed
  // 2026-12-31, da) rebuilds with fixed tasks instead of making
  // the member wait until tomorrow. A part-done list is kept.
  const brokenTask = current?.items?.some(i =>
    i.proof === 'progress-reply' ||
    /phone in another room|no phone|phone off|phone away|no scrolling|lights out/i
      .test(i.text || ''));
  const outdated = current && !current.done && itemsDone(current) === 0 &&
    (current.items.length !== expectedCount || goalsChanged ||
     legacyQuest || brokenTask ||
     !current.items.every(validItem) ||
     !Number.isFinite(current.xp));
  if (current && !outdated &&
      (!regenerate || current.done || itemsDone(current) > 0)) {
    // Old stored quest kept (part done): coin fields are dropped
    // unpaid, and an unfinished guild task (guilds are gone) is
    // swapped for a server task that can still be completed.
    delete current.coins; delete current.bonusCoins;
    current.goals = cleanGoals(current.goals);
    for (const item of current.items) {
      // Started list stays as issued; only its goal labels move
      // to the 8-goal names so proof captions still match.
      if (item.kind) item.kind = migrateGoal(item.kind);
      if (item.taskId) {
        const [goal, ...rest] = String(item.taskId).split(':');
        item.taskId = [migrateGoal(goal), ...rest].join(':');
      }
      delete item.paidCoins; delete item.paidBonusCoins;
      if (!item.done && item.proof === 'guild') {
        const swap = SERVER_ITEMS.find(x =>
          !current.items.some(y => y.proof === x.proof)) || SERVER_ITEMS[0];
        item.kind = 'server'; item.proof = swap.proof; item.text = swap.text;
        current.lines = current.items.map(x => x.text);
      }
    }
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
  if (!q?.partialPay) return { shareXp: 0, bonusXp: q?.xp || 0 };
  const shareXp = Math.floor((q.xp || 0) * 0.7 / n);
  return { shareXp, bonusXp: (q.xp || 0) - shareXp * n };
}
// Complete the first unfinished item matching the verified proof
// (no proof = first unfinished). Each finished task pays its
// share right away; the last one also pays the completion bonus.
// Quest XP is not limited by the progress-photo once-a-day rule.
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
  delete q.coins; delete q.bonusCoins; // old quests: XP only now
  const pay = (item, complete) => {
    const xp = split.shareXp + (complete ? split.bonusXp : 0);
    item.paidXp = xp;
    item.paidBonusXp = complete ? split.bonusXp : 0;
    if (complete) q.bonusXp = split.bonusXp;
    rec.xp = Math.max(0, rec.xp || 0) + xp;
    return { xp };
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
      const last = q.items.at(-1);
      last.paidXp = (last.paidXp || 0) + owedXp;
      q.bonusXp = split.bonusXp;
      last.paidBonusXp = split.bonusXp;
      rec.xp = Math.max(0, rec.xp || 0) + owedXp;
      return { ok: true, quest: q, item: last, complete: true,
        xp: owedXp, totalXp: q.xp || 0,
        doneCount: q.items.length,
        total: q.items.length, remaining: 0,
        rank: rankForXp(rec.xp) };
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
  const { xp } = pay(item, complete);
  return { ok: true, quest: q, item, complete, xp,
    totalXp: q.xp || 0, doneCount,
    total: q.items.length, remaining: q.items.length - doneCount,
    rank: rankForXp(rec.xp) };
}
// Proof deleted later: un-tick that task and take back exactly
// what it paid (its share, plus the completion bonus if the list
// was finished). Floor 0 — never negative.
export function revokeQuestItem(rec, q, item) {
  const g = ensureGame(rec);
  if (!q || !item || !item.done) return { ok: false };
  let xp = item.paidXp || 0;
  if (q.done) {
    if (item.paidXp === undefined) xp = q.xp || 0;
    else if (!item.paidBonusXp) xp += q.bonusXp || 0;
    q.done = false;
    g.questsDone = Math.max(0, (g.questsDone || 0) - 1);
  }
  item.done = false;
  delete item.proofMsgId; delete item.paidXp;
  delete item.paidBonusXp; delete item.paidCoins; delete item.paidBonusCoins;
  if (item.proofKey && Array.isArray(g.usedProofs))
    g.usedProofs = g.usedProofs.filter(k => k !== item.proofKey);
  delete item.proofKey;
  rec.xp = Math.max(0, (rec.xp || 0) - xp);
  return { ok: true, xp };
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
