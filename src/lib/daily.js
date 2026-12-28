// Daily quote + one small task (text only — manga image cards are made
// outside the bot). Rotates by IST date so every day is different.
export const DAILY_POSTS = [
  ['Nobody is coming to save you. Become your own hero.', 'Write today\'s one goal in #chat. Just one line.'],
  ['Motivation dies. Discipline stays.', '25 minutes silent focus in the focus VC. Phone away.'],
  ['You do not need a perfect day. You need a done day.', 'Finish the smallest pending task first.'],
  ['Slow progress is still progress.', 'Post one win in #progress, however small.'],
  ['Your future self is watching you right now.', 'No scrolling for the first hour after waking up.'],
  ['Hard days build strong people.', 'Ask for help in #help instead of suffering silently.'],
  ['Consistency beats intensity.', 'Do the same small habit today that you did yesterday.'],
  ['Excuses sound best to the person making them.', 'Replace one excuse with a 10-minute start.'],
  ['Discipline is choosing what you want most over what you want now.', 'Study first, reels later. Timer on.'],
  ['You are one decision away from a different life.', 'Decide your #partner buddy today, or check on yours.'],
  ['Fall seven times, stand up eight.', 'Redo one question you got wrong. Only one.'],
  ['Quiet work, loud results.', 'One silent focus session. No talking, just work.'],
  ['The pain of discipline is less than the pain of regret.', 'Revise one weak topic for 20 minutes.'],
  ['Do it tired. Do it slow. Just do it.', 'Start before you feel ready. 5 minutes counts.'],
];
export function dailyForDate(istDate) { // 'YYYY-MM-DD'
  const n = Math.floor(Date.parse(istDate + 'T00:00:00Z') / 86_400_000);
  const [quote, task] = DAILY_POSTS[((n % DAILY_POSTS.length) + DAILY_POSTS.length) % DAILY_POSTS.length];
  return { quote, task };
}
export function istParts(now = new Date()) {
  const ist = new Date(now.getTime() + (5 * 60 + 30) * 60_000);
  return { date: ist.toISOString().slice(0, 10), hour: ist.getUTCHours() };
}
export function shouldPostDaily(lastPostedDate, now = new Date(), hourIST = 7) {
  const { date, hour } = istParts(now);
  return hour >= hourIST && lastPostedDate !== date;
}
