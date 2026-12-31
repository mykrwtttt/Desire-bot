// Quest task bank (da, 2026-12-30; broken tasks fixed
// 2026-12-31): a proper list, not "study 14 minutes". Every goal
// has its own real tasks; the rank sets the load — E is about
// 1 hour of study (light for workout), SS is up to 6 hours (hard
// split training for workout, never one unsafe block).
// 8 goals x 7 ranks x 8 tasks = 448 bank entries. Each entry pairs
// a goal-specific action with a rank-specific session shape, so
// tasks at the same rank differ in both what and how.
// Every task is doable at home and provable with one photo: the
// action ends in something you can photograph (finished work, a
// written page, a clean space, your workout area), and every
// session shape ends the same way (photo of the finished work, a
// timer screenshot, or a written result page). No unprovable
// rules — nothing about where a phone sits or what you avoided.
// Pure logic, no discord.js. All-English, realistic, safe: no
// dangerous exercise, no fasting, breaks and recovery built in.

export const BANK_RANKS = ['E', 'D', 'C', 'B', 'A', 'S', 'SS'];

// Total minutes per rank, by goal kind. Deep work scales 1h -> 6h.
// Body scales 30min light -> 2h split hard training (more would be
// unsafe to ask daily). Light goals scale 30min -> 2.5h.
const MINUTES = {
  deep: [60, 90, 120, 150, 210, 300, 360],
  workout: [30, 40, 50, 60, 80, 90, 120],
  light: [30, 40, 60, 80, 90, 120, 150],
};

export const fmtMinutes = (m) => {
  const v = Math.round(m);
  return v < 60 || v % 30 ? `${v} minutes`
    : v === 60 ? '1 hour' : `${v / 60} hours`;
};

// Session shapes per kind x rank: {T} = total, {H} = half. The
// wording hardens with rank, so an SS task reads SS even before
// the hours land. Every shape ends in proof you can photograph:
// the finished work, a timer screenshot, or a written result.
const SHAPES = {
  deep: {
    E: ['{T} total. End with a photo of your finished work',
      'Two sessions of {H} with a real break between. Photo of the finished work at the end',
      '{T} total, easiest part first. End with a photo of what you finished',
      '{T} in one sitting with a timer running. Screenshot the timer at the end',
      '{T} total, then write what you finished on one page and photo it',
      'Split it: {H} now, {H} later today. Photo of the finished work after the second part',
      '{T} total at a clean desk. End with a photo of your work on the desk',
      '{T} total with a timer running. Photo your work and the timer at the end'],
    D: ['{T} total. End with a photo of your finished work',
      'Two sessions of {H} with a break between. Photo of the finished work at the end',
      '{T} total, hardest part first. End with a photo of what you finished',
      '{H} in the morning, {H} in the evening. Photo of the finished work after the evening part',
      '{T} total with a timer running, then write your result on one page and photo it',
      'Three focused blocks adding up to {T}. Photo of the finished work at the end',
      '{T} total at a clean desk, only what you need on it. End with a photo of your work',
      'Finish {T} before dinner. End with a photo of your finished work'],
    C: ['{T} total in focused blocks, short breaks between. End with a photo of your finished work',
      'Two sessions of {H} with a break between. Photo of the finished work at the end',
      '{T} total, hardest part first. End with a photo of what you finished',
      '{H} in the morning, {H} in the evening. Photo of the finished work after the evening part',
      '{T} total, then write what you learned on one page and photo it',
      'Timed rounds adding up to {T}. Screenshot the timer and photo your work at the end',
      '{T} total at a clean desk. End with a photo of your work on the desk',
      'Finish {T} before evening. End with a photo of your finished work'],
    B: ['{T} total in focused blocks, short breaks between. End with a photo of your finished work',
      'Two deep sessions of {H}. Photo of the finished work at the end',
      '{T} total, weakest part gets the most time. End with a photo of what you finished',
      '{H} in the morning, {H} in the evening. Photo of the finished work after the evening part',
      '{T} total, then write a short review of the work and photo it',
      'Timed blocks adding up to {T}. Screenshot the timer and photo your work at the end',
      '{T} total, hardest version you can handle. End with a photo of your finished work',
      'Beat your best day: {T} total with a timer running. Photo your work and the timer at the end'],
    A: ['{T} total in deep blocks, breaks planned. End with a photo of your finished work',
      'Two sessions of {H}, full focus in both. Photo of the finished work at the end',
      '{T} total, hardest part first and longest. End with a photo of what you finished',
      '{H} in the morning, {H} in the evening. Photo of the finished work after the evening part',
      '{T} total, finish with a written review page and photo it',
      'Deep blocks adding up to {T}. Photo of the finished work at the end',
      '{T} total, push past the point where you usually stop. End with a photo of your finished work',
      'Beat your best day: {T} total, every block timed. Screenshot the timer and photo your work at the end'],
    S: ['{T} total in deep blocks, breaks planned. End with a photo of your finished work',
      'Two long sessions of {H}. Photo of the finished work at the end',
      '{T} total, only the hardest work counts. End with a photo of what you finished',
      '{H} in the morning, {H} in the evening, full focus both. Photo of the finished work after the evening part',
      '{T} total, end with a written review of what changed and photo it',
      'Timed deep blocks adding up to {T}. Screenshot the timer and photo your work at the end',
      '{T} total, no shortcuts, no easy parts. End with a photo of your finished work',
      'Your best day yet: {T} total, tracked block by block. Photo your work and your written track record at the end'],
    SS: ['{T} total in deep blocks, breaks planned. End with a photo of your finished work',
      'Two sessions of {H}, morning and evening. Photo of the finished work at the end',
      '{T} total, hardest work only. End with a photo of what you finished',
      '{H} before noon, {H} after, full focus in both. Photo of the finished work after the second part',
      '{T} total, finish with a written review and tomorrow\'s plan on one page, and photo it',
      'Deep blocks adding up to {T}, every block timed. Screenshot the timer and photo your work at the end',
      '{T} total, the standard you want to be known for. End with a photo of your finished work',
      'Beat your best day: {T} total, tracked block by block. Photo your work and your written track record at the end'],
  },
  workout: {
    E: ['{T} total, easy pace, stop if anything hurts. End with a photo of your workout space and timer',
      'Two easy sessions of {H}, rest between. Photo of your workout space at the end',
      '{T} total, slow and clean form over speed. End with a photo of your workout space',
      '{T} total, walk breaks whenever you need them. End with a photo of your workout space and timer',
      '{T} total, finish feeling better than you started. Write your rounds on paper and photo it',
      'Split it: {H} now, {H} later today. Photo of your workout space after the second part',
      '{T} total, light effort, breathe easy. End with a photo of your workout space',
      '{T} total, no rushing, good form first. End with a photo of your workout space and timer'],
    D: ['{T} total, steady pace, good form. End with a photo of your workout space and timer',
      'Two sessions of {H}, rest between. Photo of your workout space at the end',
      '{T} total, push a little past comfortable. Write your reps on paper and photo it',
      '{H} in the morning, {H} in the evening, easy pace both. Photo of your workout space after the evening part',
      '{T} total, write every round and rep on paper as you go, and photo the page at the end',
      'Rounds adding up to {T}, short rests between. End with a photo of your workout space and timer',
      '{T} total, clean form, no swinging or rushing. End with a photo of your workout space',
      'Finish {T} before dinner, stretch after. End with a photo of your workout space'],
    C: ['{T} total, steady hard effort, good form. End with a photo of your workout space and timer',
      'Two sessions of {H}, full rest between. Photo of your workout space at the end',
      '{T} total, beat your last reps. Write your new reps on paper and photo it',
      '{H} in the morning, {H} in the evening. Photo of your workout space after the evening part',
      '{T} total, write every set on paper, stretch after, and photo the page at the end',
      'Timed rounds adding up to {T}. Screenshot the timer and photo your workout space at the end',
      '{T} total, last round is your strongest. End with a photo of your workout space and timer',
      '{T} total, short rests only between rounds. End with a photo of your workout space'],
    B: ['{T} total, hard effort, form stays clean. End with a photo of your workout space and timer',
      'Two sessions of {H}, food and rest between. Photo of your workout space at the end',
      '{T} total, beat your best numbers. Write the new numbers on paper and photo it',
      '{H} in the morning, {H} in the evening, hard both times. Photo of your workout space after the evening part',
      '{T} total, write every set and rep on paper, and photo the page at the end',
      'Hard rounds adding up to {T}, short rests only. Screenshot the timer and photo your workout space at the end',
      '{T} total, finish with your hardest round. End with a photo of your workout space and timer',
      '{T} total, stretch and eat well after. End with a photo of your workout space'],
    A: ['{T} total, hard training, form never breaks. End with a photo of your workout space and timer',
      'Two sessions of {H}, full rest and food between. Photo of your workout space at the end',
      '{T} total, beat your best day. Write your numbers on paper and photo it',
      '{H} in the morning, {H} in the evening, both hard. Photo of your workout space after the evening part',
      '{T} total, every set written on paper. Photo the page at the end',
      'Hard rounds adding up to {T}, rests stay short. Screenshot the timer and photo your workout space at the end',
      '{T} total, push past where you usually stop. End with a photo of your workout space and timer',
      '{T} total, stretch and eat well after. End with a photo of your workout space'],
    S: ['{T} total, hardest training you can do safely. End with a photo of your workout space and timer',
      'Two hard sessions of {H}, rest and food between. Photo of your workout space at the end',
      '{T} total, beat every number from last week. Write the new numbers on paper and photo it',
      '{H} in the morning, {H} in the evening, full effort both. Photo of your workout space after the evening part',
      '{T} total, tracked set by set on paper. Photo the page at the end',
      'Hard rounds adding up to {T}, no wasted rest. Screenshot the timer and photo your workout space at the end',
      '{T} total, last round strongest, form clean. End with a photo of your workout space and timer',
      '{T} total, then stretch, eat and recover properly. End with a photo of your workout space'],
    SS: ['{T} total across the day, hardest safe training. End with a photo of your workout space and timer',
      'Two sessions of {H}, morning and evening, full rest between. Photo of your workout space at the end',
      '{T} total, beat your best day, form stays clean. Write your numbers on paper and photo it',
      '{H} before noon, {H} in the evening, food and rest between. Photo of your workout space after the evening part',
      '{T} total, every set written on paper, stretch after. Photo the page at the end',
      'Hard rounds adding up to {T}, recover between rounds. Screenshot the timer and photo your workout space at the end',
      '{T} total, the standard you want to be known for. End with a photo of your workout space and timer',
      '{T} total, then eat well and sleep early — recovery is training. End with a photo of your workout space'],
  },
  light: {
    E: ['{T} total on this today. End with a photo of the finished result',
      'Two rounds across the day, morning and evening, {T} total. Photo of the finished result at the end',
      '{T} total, start small and finish it. End with a photo of the finished result',
      '{T} in one go with a timer running. Screenshot the timer at the end',
      '{T} total, then write how it went on paper and photo it',
      'Split it across the day, {T} total. Photo of the finished result after the second part',
      '{T} total, calm and unhurried. End with a photo of the finished result',
      '{T} total with a timer running. Photo the finished result and the timer at the end'],
    D: ['{T} total on this today. End with a photo of the finished result',
      'Two rounds across the day, morning and evening, {T} total. Photo of the finished result at the end',
      '{T} total, hardest part first. End with a photo of the finished result',
      '{T} in one go with a timer running. Screenshot the timer at the end',
      '{T} total, then write how it went on paper and photo it',
      'Split it across the day, {T} total. Photo of the finished result after the second part',
      'Finish {T} before dinner. End with a photo of the finished result',
      '{T} total, write your result on paper honestly and photo it'],
    C: ['{T} total on this today, done properly start to finish. End with a photo of the finished result',
      'Two rounds across the day, morning and evening, {T} total, both done properly. Photo of the finished result at the end',
      '{T} total, hardest part first. End with a photo of the finished result',
      '{T} in one go, full focus, timer running. Screenshot the timer at the end',
      '{T} total, then write what changed on paper and photo it',
      'Split it across the day, {T} total, nothing skipped. Photo of the finished result after the second part',
      'Finish {T} before evening. End with a photo of the finished result',
      '{T} total, no shortcuts. End with a photo of the finished result'],
    B: ['{T} total on this today, done properly start to finish. End with a photo of the finished result',
      'Two rounds across the day, morning and evening, {T} total, full effort both. Photo of the finished result at the end',
      '{T} total, weakest part gets the most time. End with a photo of the finished result',
      '{T} in one go, hardest version you can handle, timer running. Screenshot the timer at the end',
      '{T} total, then write a short review on paper and photo it',
      'Split it across the day, {T} total, every part done. Photo of the finished result after the second part',
      'Beat your best day: {T} total with a timer running. Photo the finished result and the timer at the end',
      '{T} total, no shortcuts. End with a photo of the finished result'],
    A: ['{T} total on this today, breaks planned. End with a photo of the finished result',
      'Two rounds across the day, morning and evening, {T} total, full focus both. Photo of the finished result at the end',
      '{T} total, hardest part first and longest. End with a photo of the finished result',
      '{T} in one go, push past where you usually stop, timer running. Screenshot the timer at the end',
      '{T} total, finish with a written review page and photo it',
      'Split it across the day, {T} total, nothing left for tomorrow. Photo of the finished result after the second part',
      'Beat your best day: {T} total, every round timed. Photo the finished result and the timer at the end',
      '{T} total, the standard you want to keep. End with a photo of the finished result'],
    S: ['{T} total on this today, done properly start to finish. End with a photo of the finished result',
      'Two long rounds across the day, morning and evening, {T} total. Photo of the finished result at the end',
      '{T} total, only the hardest parts count. End with a photo of the finished result',
      '{T} in one go, full focus start to finish, timer running. Screenshot the timer at the end',
      '{T} total, end with a written review of what changed and photo it',
      'Split it across the day, {T} total, every part done properly. Photo of the finished result after the second part',
      'Your best day yet: {T} total, tracked round by round on paper. Photo the finished result and the page at the end',
      '{T} total, no shortcuts, no easy parts. End with a photo of the finished result'],
    SS: ['{T} total on this today, breaks planned. End with a photo of the finished result',
      'Two rounds across the day, morning and evening, {T} total, full focus in both. Photo of the finished result at the end',
      '{T} total, hardest parts only. End with a photo of the finished result',
      'One round before noon, one round after, {T} total, both done properly. Photo of the finished result after the second round',
      '{T} total, finish with a written review and tomorrow\'s plan on one page, and photo it',
      'Rounds across the day adding up to {T}, every round written on paper. Photo the finished result and the page at the end',
      '{T} total, the standard you want to be known for. End with a photo of the finished result',
      'Beat your best day: {T} total, tracked round by round on paper. Photo the finished result and the page at the end'],
  },
};

// Goal-specific actions: 8 per goal, timeless (the shape carries
// the load), completable at home in a day, safe, and each one
// ends in something a single photo can prove. Never another
// quest's action — no helping/replying/channel tasks here.
export const GOAL_TASKS = {
  study: { kind: 'deep', actions: [
    'Solve practice questions from your weakest chapter and mark every mistake in your notebook',
    'Revise one full chapter, then write its summary from memory on one page',
    'Learn one new topic, solve questions on it, and write the answers in your notebook',
    'Redo the questions you got wrong last time and write the correct method for each one',
    'Make flashcards for one chapter and test yourself on every card',
    'Write answers to previous-year questions, timed like the real paper',
    'Write one topic\'s full explanation in your own words, with one example for each point',
    'Finish the chapter you keep postponing: write its notes and solve its questions',
  ] },
  habits: { kind: 'light', actions: [
    'Make your bed, open the curtains, and tidy your room',
    'Plan tomorrow tonight: write your three main tasks on paper',
    'Clean and set up your space for tomorrow',
    'Stretch your full body slowly, then set up your desk for work',
    'Write your day review: what worked, what did not, and one fix for tomorrow',
    'Prepare everything for tomorrow: lay out your clothes, pack your bag, clear your desk',
    'Deep-clean one thing you keep ignoring: your desk drawers, your shelf, or your bag',
    'Prepare one healthy meal or snack plate yourself and clean the kitchen counter after',
  ] },
  coding: { kind: 'deep', actions: [
    'Build one small feature in your project and run it on screen',
    'Solve coding problems and write why each solution works in comments',
    'Rebuild something you use daily, your own version, and run it on screen',
    'Fix the bug you have been avoiding and write what caused it',
    'Learn one new concept and use it in real code today',
    'Refactor old code until it reads clean, then run it to prove it still works',
    'Follow a tutorial, then rebuild it from memory without watching',
    'Ship something small today: a page, a script, or a tool that runs',
  ] },
  reading: { kind: 'deep', actions: [
    'Read your book and write three lines about what you read',
    'Read the chapter you keep skipping and write notes on the side',
    'Read and write down only the lines you will actually use',
    'Finish one full chapter and write its summary in your own words',
    'Read something hard and summarise it in your own words on one page',
    'Re-read your favourite part and write why it works',
    'Read one chapter and write five questions it made you think of',
    'Read, then write what you will apply from it today and do that one thing',
  ] },
  workout: { kind: 'workout', actions: [
    'Full-body home session: squats, push-ups, glute bridges, and plank, round after round',
    'Cardio at home: jumping jacks, high knees, mountain climbers, and fast marching in place',
    'Legs and core session at home: squats, lunges, calf raises, and lying leg raises',
    'Upper-body session at home: push-ups, pike push-ups, wall push-ups, and plank shoulder taps',
    'Core session at home: plank, side plank, bicycle crunches, and lying leg raises',
    'Low-impact full-body session at home: step-back lunges, wall sit, glute bridges, and marching in place',
    'Strength circuit at home: squats, push-ups, lunges, and plank, with short rests',
    'Bodyweight circuit at home: burpees, squats, push-ups, and mountain climbers',
  ] },
  language: { kind: 'deep', actions: [
    'Learn new words and write two sentences with each one',
    'Copy one page of text in your target language by hand and underline the new words',
    'Write a full page about your day in your target language, no switching languages',
    'Write a short paragraph, check it, and rewrite the corrected version',
    'Watch one video in your target language and write down ten new words with their meanings',
    'Practise the grammar rule you keep getting wrong with written exercises',
    'Read a story in your target language and write the new words with their meanings',
    'Write a dialogue between two people in your target language and check it line by line',
  ] },
  business: { kind: 'deep', actions: [
    'Write your offer on one page: who it is for, what they get, and why they care',
    'Build or improve one page, post, or product and screenshot the finished result',
    'Study one competitor and write what they do better, point by point',
    'Write one full post that shows your work, ready to publish',
    'Improve your product using real feedback and write what you changed',
    'Plan your next seven days of business work, written day by day',
    'Learn one business skill and apply it in your work the same day',
    'Write this week\'s numbers on one page: sales, costs, and one change you will make',
  ] },
  art: { kind: 'deep', actions: [
    'Draw from reference: one subject, full focus, finished piece at the end',
    'Practise the basics you avoid — hands, faces or perspective — one full page of them',
    'Finish one piece start to finish, no restarting',
    'Copy a master work and write how it was built next to your copy',
    'Sketch quickly: one full page of small drawings, no erasing',
    'Work on colour and shading in one piece until it is finished',
    'Draw your own idea without reference, one finished piece',
    'Redraw an old piece and keep both side by side to compare',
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
// Floor (da, 2026-12-31): no tiny tasks — goal and workout tasks
// are at least 30 minutes, habits at least 20.
export const taskFloorMinutes = (kind) => kind === 'light' ? 20 : 30;
export function bankTaskText(task, minutes) {
  const def = GOAL_TASKS[task.goal] || GOAL_TASKS.habits;
  const m = Math.max(taskFloorMinutes(def.kind), Math.round(minutes));
  return `${def.actions[task.index]} — ${SHAPES[def.kind][task.rank][task.index]
    .replaceAll('{T}', fmtMinutes(m))
    .replaceAll('{H}', fmtMinutes(m / 2))}`;
}
export const goalKind = (goal) => (GOAL_TASKS[goal] || GOAL_TASKS.habits).kind;
