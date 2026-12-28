// Rules buttons content: server map + guide, built from the real
// structure so channel names never drift. Pure helpers for tests.
import { STRUCTURE } from './structure.js';

export const RULES_BUTTONS = { map: 'rules:map', guide: 'rules:guide' };

// mention(key) -> '<#id>' or '#name' fallback (voice channels too).
const PURPOSE = {
  rules: 'read this first',
  news: 'server updates',
  intro: 'introduce yourself — name, goal, current problem',
  lvl: 'level ups land here',
  bump: 'bump the server and help Desire grow',
  chat: 'talk here — daily goals, wins, random thoughts',
  cmds: 'bot commands live here — try /help',
  daily: 'one quote, one small task, every day',
  progress: 'share your progress pics and daily wins',
  help: 'help, advice and second opinions',
  resources: 'free resources, courses, guides and useful links',
  partner: 'find your accountability buddy',
  lounge: 'voice — talk and chill together',
  focus: 'voice — silent work together, speaking is off on purpose',
};

export function serverMapText(mention, SEP) {
  const lines = STRUCTURE
    .filter((c) => c.category !== 'staff')
    .map((c) =>
      `**${c.category}**\n\n` +
      c.channels.map((ch) => `${mention(ch.name)} — ${PURPOSE[ch.name] || ch.topic}`).join('\n\n'))
    .join(`\n\n${SEP}\n\n`);
  return `${SEP}\n\n${lines}\n\n${SEP}`;
}

// Guide = features/commands + what posting in each channel earns.
// Same visual style as the server map: bold heading, blank-line spacing,
// divider between sections. (The map already explains the channels.)
export function guideText(mention, SEP) {
  return `${SEP}\n\n` +
    `**features & commands**\n\n` +
    `🤝 **Buddy** — \`/buddy set @user\` asks someone to be your accountability buddy; they accept by running \`/buddy set\` on you. \`/buddy show\` and \`/buddy remove\` manage the pairing. No buddy yet? Find one in ${mention('partner')}. Pairing removes your looking-for-partner role and closes your partner posts.\n\n` +
    `🎯 **Daily** — \`/daily\` shows today's quote and one small task. The same post lands in ${mention('daily')} every morning — react, reply in the thread, and do the task.\n\n` +
    `🔥 **Streak** — \`/streak show\` is your streak, \`/streak leaderboard\` is the top streaks. Only real activity counts: posting in ${mention('progress')}, ${mention('help')}, ${mention('resources')} or ${mention('partner')} on consecutive days. Chat does not count.\n\n` +
    `⭐ **Levels** — stay active to earn XP. \`/rank\` shows your level, XP and server position; \`/leaderboard\` shows the top members. Level ups land in ${mention('lvl')}.\n\n` +
    `🎧 **Music** — join ${mention('lounge')} and use \`/play\` with a song name or YouTube link in ${mention('cmds')}. Also \`/skip\`, \`/stop\`, \`/queue\`, \`/pause\`, \`/resume\`, \`/volume\`, \`/nowplaying\`, \`/loop\` and \`/shuffle\`.\n\n` +
    `🌐 **Translate** — do not understand a message? Right-click it → Apps → **Translate to English**, or use \`/translate\` with any text. Only you see the result, nothing in chat changes.\n\n` +
    `🆘 **Report** — \`/report\` opens a private ticket with the staff. Use it for problems, reports or anything private.\n\n` +
    `💛 **Supporter progress** — \`/supporter\` shows how close you are to the supporter role. Every command is listed by \`/help\` in ${mention('cmds')}.\n\n` +
    `${SEP}\n\n` +
    `**what posting earns you**\n\n` +
    `📸 ${mention('progress')} — post your daily win or progress pic: that day counts for your **streak**, and you earn XP.\n\n` +
    `🆘 ${mention('help')} — reply and help others: **10 helpful replies** earn the **@help helper** role. Helping also counts for your streak and XP, and 50 help replies go toward supporter.\n\n` +
    `📚 ${mention('resources')} — share free guides, courses and useful links: **10 shares** earn the **@resources helper** role, and 3 posts go toward supporter. Counts for your streak too.\n\n` +
    `🤝 ${mention('partner')} — post what you are working on and support others: **10 contributions** earn the **@partner helper** role, and it counts for your streak. Posting there (or picking it in onboarding, or \`/partner looking\`) gives you the **@looking for partner** role and the bot mentions you when someone matching is still looking. Found one? Answer **No** on the bot check-in or use \`/partner found\` — role off, post closed.\n\n` +
    `🚀 ${mention('bump')} — run \`/bump\` to bump Desire on DISBOARD: **5 successful bumps** earn the **@supporter** role. Voting on Top.gg from the pinned note helps Desire grow too.\n\n` +
    `💬 ${mention('chat')} and ${mention('intro')} — talking and introducing yourself earn XP toward your levels. ${mention('daily')} is for reacting and replying to the daily task — it does not count for the streak.\n\n` +
    `${SEP}\n\n` +
    `**roles & perks**\n\n` +
    `🌱 **@member** — given automatically when you join.\n\n` +
    `⭐ **@lvl 5** — reach level 5: external emojis and stickers, attach files, embed links, threads, stream and soundboard.\n\n` +
    `⭐ **@lvl 10** — reach level 10: everything from lvl 5, plus private threads, change your nickname and priority speaker in voice.\n\n` +
    `💛 **@supporter** — 5 successful bumps in ${mention('bump')}, or 50 help replies plus 3 resource posts. Check progress with \`/supporter\`.\n\n` +
    `🛟 **Helper roles** — @help helper, @resources helper and @partner helper for 10 real contributions in that forum. Helpers get mentioned when someone still needs help.\n\n` +
    `${SEP}\n\nGet a little better every day.`;
}
