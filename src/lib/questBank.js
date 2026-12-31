// Quest task bank (da, 2026-12-30): a proper list, not "study 14
// minutes". Every goal has its own real tasks; the rank sets the
// load — E is about 1 hour of study (light for body), SS is up to
// 6 hours (hard split training for body, never one unsafe block).
// 16 goals x 7 ranks x 8 tasks = 896 bank entries. Each entry pairs
// a goal-specific action with a rank-specific session shape, so
// tasks at the same rank differ in both what and how.
// Pure logic, no discord.js. All-English, realistic, safe: no
// dangerous exercise, no fasting, breaks and recovery built in.

export const BANK_RANKS = ['E', 'D', 'C', 'B', 'A', 'S', 'SS'];

// Total minutes per rank, by goal kind. Deep work scales 1h -> 6h.
// Body scales 30min light -> 2h split hard training (more would be
// unsafe to ask daily). Light goals scale 30min -> 2.5h.
const MINUTES = {
  deep: [60, 90, 120, 150, 210, 300, 360],
  body: [30, 40, 50, 60, 80, 90, 120],
  light: [30, 40, 60, 80, 90, 120, 150],
};

export const fmtMinutes = (m) => {
  const v = Math.round(m);
  return v < 60 || v % 30 ? `${v} minutes`
    : v === 60 ? '1 hour' : `${v / 60} hours`;
};

// Session shapes per kind x rank: {T} = total, {H} = half. The
// wording hardens with rank, so an SS task reads SS even before
// the hours land.
const SHAPES = {
  deep: {
    E: ['{T} total, phone in another room',
      'Two sessions of {H}, with a real break between',
      '{T} total, start with the easiest part',
      '{T} in one sitting, no phone',
      '{T} total, write down what you finished',
      'Split it: {H} now, {H} later today',
      '{T} total at a clean desk, only what you need',
      '{T} total, no scrolling breaks'],
    D: ['{T} total, phone in another room',
      'Two sessions of {H}, break between, no phone in either',
      '{T} total, hardest part first',
      '{H} in the morning, {H} in the evening',
      '{T} total, track your time and write the result',
      'Three focused blocks adding up to {T}',
      '{T} total, no music, no phone, full focus',
      'Finish {T} before dinner'],
    C: ['{T} total in focused blocks, short breaks between',
      'Two sessions of {H}, phone away in both',
      '{T} total, hardest part first, no easy start',
      '{H} in the morning, {H} in the evening',
      '{T} total, write what you learned at the end',
      'Timed rounds adding up to {T}, beat your last pace',
      '{T} total, no phone in the room',
      'Finish {T} before evening'],
    B: ['{T} total in focused blocks, phone in another room',
      'Two deep sessions of {H}',
      '{T} total, weakest part gets the most time',
      '{H} in the morning, {H} in the evening, no phone in either',
      '{T} total, then write a short review of the work',
      'Timed blocks adding up to {T}, no wasted breaks',
      '{T} total at full focus, hardest version you can handle',
      'Beat your best day: {T} total, tracked'],
    A: ['{T} total in deep blocks, phone off',
      'Two sessions of {H}, full focus in both',
      '{T} total, hardest part first and longest',
      '{H} in the morning, {H} in the evening',
      '{T} total, finish with a written review',
      'No-phone blocks adding up to {T}',
      '{T} total, push past the point where you usually stop',
      'Beat your best day: {T} total, every block timed'],
    S: ['{T} total in deep blocks, phone off, breaks planned',
      'Two long sessions of {H}',
      '{T} total, only the hardest work counts',
      '{H} in the morning, {H} in the evening, full focus',
      '{T} total, end with a written review of what changed',
      'Timed deep blocks adding up to {T}',
      '{T} total, no shortcuts, no easy parts',
      'Your best day yet: {T} total, tracked block by block'],
    SS: ['{T} total in deep blocks, phone off, breaks planned',
      'Two sessions of {H}, morning and evening',
      '{T} total, hardest work only, no comfort zone',
      '{H} before noon, {H} after, full focus in both',
      '{T} total, finish with a written review and tomorrow\'s plan',
      'Deep blocks adding up to {T}, every block timed',
      '{T} total, the standard you want to be known for',
      'Beat your best day: {T} total, no phone, no shortcuts'],
  },
  body: {
    E: ['{T} total, easy pace, stop if anything hurts',
      'Two easy sessions of {H}, rest between',
      '{T} total, slow and clean form over speed',
      '{T} total, walk breaks whenever you need them',
      '{T} total, finish feeling better than you started',
      'Split it: {H} now, {H} later today',
      '{T} total, light effort, breathe easy',
      '{T} total, no rushing, good form first'],
    D: ['{T} total, steady pace, good form',
      'Two sessions of {H}, rest between',
      '{T} total, push a little past comfortable',
      '{H} in the morning, {H} in the evening, easy pace both',
      '{T} total, track your reps or distance',
      'Rounds adding up to {T}, short rests between',
      '{T} total, clean form, no swinging or rushing',
      'Finish {T} before dinner, stretch after'],
    C: ['{T} total, steady hard effort, good form',
      'Two sessions of {H}, full rest between',
      '{T} total, beat your last reps or distance',
      '{H} in the morning, {H} in the evening',
      '{T} total, track everything, stretch after',
      'Timed rounds adding up to {T}',
      '{T} total, last round is your strongest',
      '{T} total, no phone breaks between rounds'],
    B: ['{T} total, hard effort, form stays clean',
      'Two sessions of {H}, food and rest between',
      '{T} total, beat your best numbers',
      '{H} in the morning, {H} in the evening, hard both times',
      '{T} total, track reps, weight or distance',
      'Hard rounds adding up to {T}, short rests only',
      '{T} total, finish with your hardest round',
      '{T} total, stretch and eat well after'],
    A: ['{T} total, hard training, form never breaks',
      'Two sessions of {H}, full rest and food between',
      '{T} total, beat your best day',
      '{H} in the morning, {H} in the evening, both hard',
      '{T} total, every set tracked',
      'Hard rounds adding up to {T}, rests stay short',
      '{T} total, push past where you usually stop',
      '{T} total, stretch, eat, sleep early tonight'],
    S: ['{T} total, hardest training you can do safely',
      'Two hard sessions of {H}, rest and food between',
      '{T} total, beat every number from last week',
      '{H} in the morning, {H} in the evening, full effort both',
      '{T} total, tracked set by set',
      'Hard rounds adding up to {T}, no wasted rest',
      '{T} total, last round strongest, form clean',
      '{T} total, then stretch, eat and recover properly'],
    SS: ['{T} total across the day, hardest safe training',
      'Two sessions of {H}, morning and evening, full rest between',
      '{T} total, beat your best day, form stays clean',
      '{H} before noon, {H} in the evening, food and rest between',
      '{T} total, every set tracked, stretch after',
      'Hard rounds adding up to {T}, recover between rounds',
      '{T} total, the standard you want to be known for',
      '{T} total, then eat well and sleep early — recovery is training'],
  },
  light: {
    E: ['{T} total on this today, phone in another room',
      'Two rounds of {H}, morning and evening',
      '{T} total, start small and finish it',
      '{T} in one sitting, no phone',
      '{T} total, write down how it went',
      'Split it: {H} now, {H} later today',
      '{T} total, calm and unhurried',
      '{T} total, no scrolling breaks'],
    D: ['{T} total on this today, phone in another room',
      'Two rounds of {H}, morning and evening',
      '{T} total, hardest part first',
      '{T} in one sitting, no phone, no music',
      '{T} total, write down how it went',
      'Split across the day, {T} total',
      'Finish {T} before dinner',
      '{T} total, track it honestly'],
    C: ['{T} total on this today, phone away the whole time',
      'Two rounds of {H}, morning and evening, both done properly',
      '{T} total, hardest part first, no easy start',
      '{T} in one sitting, full focus',
      '{T} total, write what changed at the end',
      'Split across the day, {T} total, nothing skipped',
      'Finish {T} before evening',
      '{T} total, no shortcuts'],
    B: ['{T} total on this today, phone off',
      'Two rounds of {H}, morning and evening, full effort both',
      '{T} total, weakest part gets the most time',
      '{T} in one sitting, hardest version you can handle',
      '{T} total, then write a short review',
      'Split across the day, {T} total, every part done',
      'Beat your best day: {T} total, tracked',
      '{T} total, no excuses, no shortcuts'],
    A: ['{T} total on this today, phone off, breaks planned',
      'Two rounds of {H}, morning and evening, full focus both',
      '{T} total, hardest part first and longest',
      '{T} in one sitting, push past where you usually stop',
      '{T} total, finish with a written review',
      'Split across the day, {T} total, nothing left for tomorrow',
      'Beat your best day: {T} total, every round timed',
      '{T} total, the standard you want to keep'],
    S: ['{T} total on this today, phone off, no distractions',
      'Two long rounds of {H}, morning and evening',
      '{T} total, only the hardest parts count',
      '{T} in one sitting, full focus start to finish',
      '{T} total, end with a written review of what changed',
      'Split across the day, {T} total, every part done properly',
      'Your best day yet: {T} total, tracked round by round',
      '{T} total, no shortcuts, no easy parts'],
    SS: ['{T} total on this today, phone off, breaks planned',
      'Two rounds of {H}, morning and evening, full focus in both',
      '{T} total, hardest parts only, no comfort zone',
      '{H} before noon, {H} after, both done properly',
      '{T} total, finish with a written review and tomorrow\'s plan',
      'Rounds adding up to {T}, every round tracked',
      '{T} total, the standard you want to be known for',
      'Beat your best day: {T} total, no phone, no shortcuts'],
  },
};

// Goal-specific actions: 8 per goal, timeless (the shape carries
// the load), completable in a day, safe. Never another quest's
// action — no helping/replying/channel tasks here.
export const GOAL_TASKS = {
  body: { kind: 'body', actions: [
    'Push-ups, squats and plank in rounds',
    'Full-body workout: push, legs and core',
    'Walk or jog, then stretch your whole body',
    'Bodyweight circuit: squats, lunges, push-ups, plank',
    'Train your weakest muscle group with clean form',
    'Core session: plank, dead bugs and leg raises, slow',
    'Mobility and stretching for hips, back and shoulders',
    'Stairs or hill walk, then bodyweight rounds at the top',
  ] },
  study: { kind: 'deep', actions: [
    'Solve practice questions from your weakest chapter and mark every mistake',
    'Revise one full chapter, then write its summary from memory',
    'Learn one new topic and solve questions on it right away',
    'Redo the questions you got wrong last time, without looking at answers',
    'Make flashcards for one chapter and test yourself on all of them',
    'Write answers to previous-year questions, timed like the real paper',
    'Explain one topic out loud in your own words, then fix the gaps',
    'Finish the chapter you keep postponing, notes and questions both',
  ] },
  chess: { kind: 'deep', actions: [
    'Play rated games and review every loss',
    'Solve tactics puzzles, no guessing — calculate first',
    'Study one opening line and play it in your games',
    'Analyse your last five games and write your biggest mistake',
    'Endgame practice: king and pawn endings until they feel easy',
    'Play slow games only, think before every move',
    'Watch a strong player\'s game and guess each move before it plays',
    'Practise checkmate patterns until you spot them instantly',
  ] },
  habits: { kind: 'light', actions: [
    'Do your morning routine exactly as planned, no phone first',
    'Plan tomorrow tonight: three tasks, written down',
    'Clean and set up your space for tomorrow',
    'No-phone blocks: phone in another room while you work',
    'Write your day review: what worked, what did not',
    'Prepare everything for tomorrow — clothes, bag, desk',
    'Do the small task you keep postponing, all of it',
    'Evening wind-down routine: stretch, plan tomorrow, lights out on time',
  ] },
  coding: { kind: 'deep', actions: [
    'Build one small feature in your project, start to finish',
    'Solve coding problems and write why each solution works',
    'Rebuild something you use daily, your own version',
    'Fix the bug you have been avoiding, then write what caused it',
    'Learn one new concept and use it in real code today',
    'Refactor old code until it reads clean',
    'Follow a tutorial, then rebuild it without watching',
    'Ship something small today — a page, a script, a tool',
  ] },
  reading: { kind: 'deep', actions: [
    'Read your book and write three lines about it',
    'Read the chapter you keep skipping, notes on the side',
    'Read and highlight only what you will actually use',
    'Finish one full chapter without touching your phone',
    'Read something hard and summarise it in your own words',
    'Re-read your favourite part and write why it works',
    'Read aloud slowly, clear voice, full focus',
    'Read, then write what you will apply from it today',
  ] },
  fitness: { kind: 'body', actions: [
    'Run or brisk walk, then stretch',
    'Cardio rounds: jumping jacks, high knees, mountain climbers',
    'Cycle, swim or row — pick one and keep moving',
    'Interval session: fast minute, easy minute, repeat',
    'Full-body circuit with short rests',
    'Long walk with hills or stairs mixed in',
    'Strength circuit: squats, push-ups, rows, plank',
    'Dance, sport or active play — keep your heart rate up',
  ] },
  discipline: { kind: 'light', actions: [
    'Morning routine at your set time: up, ready, first task started',
    'Do your hardest task first, before phone or fun',
    'Keep every promise you made to yourself today, written list',
    'No social media until your main work is done',
    'Work in focused blocks with a timer, breaks earned',
    'Say no to one distraction and use that time on your goal',
    'Follow your full schedule today, block by block',
    'Finish everything on today\'s list, even the boring parts',
  ] },
  music: { kind: 'deep', actions: [
    'Practise scales and basics slowly, clean sound',
    'Learn one new section of your song, loop the hard part',
    'Play along with a recording and match its timing',
    'Practise the part you always mess up, slow first',
    'Record yourself, listen back, fix one thing',
    'Learn a new song\'s first section by ear',
    'Rhythm practice with a metronome, no rushing',
    'Play your full song start to finish, no stopping',
  ] },
  language: { kind: 'deep', actions: [
    'Learn new words and write sentences with each one',
    'Listen and repeat: shadow a native speaker recording',
    'Speak out loud about your day, no switching languages',
    'Write a short paragraph and correct it after',
    'Watch a video in your target language, subtitles off first',
    'Practise the grammar rule you keep getting wrong',
    'Read a story in your target language and note new words',
    'Record yourself speaking, listen, and redo it better',
  ] },
  business: { kind: 'deep', actions: [
    'Work on your offer: who it is for and why they care',
    'Build or improve one page, post or product',
    'Study one competitor and write what they do better',
    'Write content that shows your work, ready to post',
    'Improve your product based on real feedback',
    'Plan your next seven days of business work, written',
    'Learn one business skill and apply it the same day',
    'Review your numbers and decide one change',
  ] },
  art: { kind: 'deep', actions: [
    'Draw from reference: one subject, full focus',
    'Practise the basics you avoid — hands, faces or perspective',
    'Finish one piece start to finish, no restarting',
    'Copy a master work and study how it was built',
    'Sketch quickly: many small drawings, no erasing',
    'Work on colour and shading in one piece',
    'Draw your own idea without reference',
    'Redraw an old piece and compare how far you came',
  ] },
  exam: { kind: 'deep', actions: [
    'Solve a full previous-year paper section, timed, then check every answer',
    'Revise your weakest subject and write the formulas from memory',
    'Practise the question type you lose the most marks on',
    'Write full answers, not points — like the examiner will read them',
    'Go through your mistake notebook and redo those questions',
    'Learn the diagrams or derivations you keep avoiding',
    'Do a timed mock of one chapter and score it honestly',
    'Revise two chapters back to back and test yourself after',
  ] },
  writing: { kind: 'deep', actions: [
    'Write without editing: fill pages, fix later',
    'Finish the piece you left half-done',
    'Write one full scene, post or chapter section',
    'Rewrite yesterday\'s writing until it reads clean',
    'Write about something real from your life',
    'Practise openings: write five first lines, pick the best',
    'Write dialogue only, make each voice sound different',
    'Edit one old piece like a stranger wrote it',
  ] },
  money: { kind: 'light', actions: [
    'Track every bit of money you spent this week, written down',
    'Learn one money topic and write how it applies to you',
    'Plan your budget for the month, honest numbers',
    'Research one way to earn and write the first step',
    'Review your subscriptions and cut what you do not use',
    'Practise a skill someone would pay for',
    'Read about investing basics and write your questions',
    'Set one money goal and break it into weekly steps',
  ] },
  mindfulness: { kind: 'light', actions: [
    'Sit and breathe, bring attention back every time it wanders',
    'Body scan meditation, slow from head to feet',
    'Walk slowly and notice everything around you',
    'Sit in silence, no phone, just breathing',
    'Write your thoughts down, then sit quietly after',
    'Guided meditation, full session, no pausing',
    'Mindful stretching: slow movements, attention on your breath',
    'Count your breaths and restart whenever you lose track',
  ] },
};

// Build the bank for the given goals:
// { goal: { rank: [{ id, goal, rank, index, minutes, text }] } }
export function buildQuestBank(goals) {
  const bank = {};
  for (const goal of goals) {
    const def = GOAL_TASKS[goal] || GOAL_TASKS.habits;
    bank[goal] = {};
    BANK_RANKS.forEach((rank, ri) => {
      const minutes = MINUTES[def.kind][ri];
      bank[goal][rank] = def.actions.map((action, i) => ({
        id: `${goal}:${rank}:${i}`, goal, rank, index: i, minutes,
        kind: def.kind,
        text: `${action} — ${SHAPES[def.kind][rank][i]
          .replaceAll('{T}', fmtMinutes(minutes))
          .replaceAll('{H}', fmtMinutes(minutes / 2))}`,
      }));
    });
  }
  return bank;
}

// Pick from a goal+rank pool avoiding recently given tasks.
// recentIds is oldest-first. A task is blocked if it was given
// recently — same action at another rank counts too, so a rank-up
// does not hand back yesterday's task with bigger hours. Only when
// the whole pool is blocked does the least-recently-given task
// return. Deterministic for a given seed.
export function pickBankTask(pool, recentIds = [], seed = 0) {
  const recent = Array.isArray(recentIds) ? recentIds : [];
  const blockedAt = new Map(); // pool index -> latest position in recent
  recent.forEach((id, pos) => {
    const [g, , idx] = String(id).split(':');
    if (g === pool[0]?.goal && pool[Number(idx)])
      blockedAt.set(Number(idx), pos);
  });
  const fresh = pool.filter(t => !blockedAt.has(t.index));
  if (fresh.length) return fresh[Math.abs(seed) % fresh.length];
  return [...pool].sort((a, b) =>
    (blockedAt.get(a.index) ?? -1) - (blockedAt.get(b.index) ?? -1))[0];
}

// Same bank task at a scaled load: when a day carries many tasks
// (many picked goals) or the rank total must stay human, each
// task's minutes shrink but its action + session shape stay.
export function bankTaskText(task, minutes) {
  const def = GOAL_TASKS[task.goal] || GOAL_TASKS.habits;
  const m = Math.max(10, Math.round(minutes));
  return `${def.actions[task.index]} — ${SHAPES[def.kind][task.rank][task.index]
    .replaceAll('{T}', fmtMinutes(m))
    .replaceAll('{H}', fmtMinutes(m / 2))}`;
}
export const goalKind = (goal) => (GOAL_TASKS[goal] || GOAL_TASKS.habits).kind;
