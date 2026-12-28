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

export function guideText(mention, SEP) {
  return `${SEP}\n\n` +
    `👋 **Start here** — read ${mention('rules')}, then give your intro in ${mention('intro')}: your name, your goal, and what you are struggling with.\n\n` +
    `🎯 **Daily goals** — every morning set one small goal in ${mention('daily')}, and come back at night to say how it went. Simple, but it keeps you honest.\n\n` +
    `🎧 **Silent focus** — sit in ${mention('focus')} and work quietly with others. No talking there, on purpose. Want to talk instead? ${mention('lounge')} is for that.\n\n` +
    `📸 **Progress** — share your wins and progress pics in ${mention('progress')} and watch your streak grow.\n\n` +
    `🆘 **Help** — stuck on something? Open a post in ${mention('help')} for help, advice or a second opinion. Helpers will guide you.\n\n` +
    `📚 **Resources** — free guides, courses and useful links shared by members in ${mention('resources')}.\n\n` +
    `🤝 **Partner** — find an accountability buddy in ${mention('partner')} and grow together every day.\n\n` +
    `⭐ **Levels and commands** — stay active to earn XP and roles; level ups show in ${mention('lvl')}. Bot commands work in ${mention('cmds')} — try \`/help\`. ` +
    `Server updates land in ${mention('news')}, everyday talk is in ${mention('chat')}, and ${mention('bump')} is where you help Desire grow.\n\n` +
    `${SEP}\n\nGet a little better every day.`;
}
