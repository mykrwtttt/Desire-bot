// Rules buttons content: server map + guide, built from the real
// structure so channel names never drift. Pure helpers for tests.
import { STRUCTURE } from './structure.js';

export const RULES_BUTTONS = { map: 'rules:map', guide: 'rules:guide', ticket: 'rules:ticket' };

// mention(key) -> '<#id>' or '#name' fallback (voice channels too).
const PURPOSE = {
  entrance: 'rules + start here',
  news: 'server updates',
  intro: 'introduce yourself',
  ranks: 'rank-up announcements',
  bump: 'bump + vote, help Desire grow',
  chat: 'talk here',
  cmds: 'bot commands — try /help',
  advice: 'advice and second opinions',
  progress: 'progress photos — XP + streak',
  help: 'get help',
  resources: 'free guides and tools, no links',
  partner: 'find an accountability partner',
  lounge: 'voice — talk and chill',
  focus: 'voice — silent work together',
};

export function serverMapText(mention, SEP) {
  return STRUCTURE
    .filter((c) => c.category !== 'staff' && c.category !== 'tickets')
    .map((c) =>
      `**${c.category}**\n` +
      c.channels.map((ch) => `${mention(ch.name)} — ${PURPOSE[ch.name] || ch.topic}`).join('\n'))
    .join('\n\n');
}

// Discord caps one embed description at 4096 chars; with real
// channel mentions the guide is longer, so it rides as two embeds
// in the same ephemeral reply, split on section dividers.
export function splitEmbedText(text, SEP, limit = 3800) {
  const parts = String(text).split(`\n\n${SEP}\n\n`);
  const chunks = [];
  let cur = '';
  for (const part of parts) {
    const next = cur ? `${cur}\n\n${SEP}\n\n${part}` : part;
    if (next.length > limit && cur) { chunks.push(cur); cur = part; }
    else cur = next;
  }
  if (cur) chunks.push(cur);
  return chunks.length ? chunks : [String(text)];
}

// Guide: streak + XP, rank from XP, 10 commands. Short text
// embed, no image repeating it. Map explains channels; guide
// explains how Desire works.
export function guideText(mention, SEP) {
  return `**Streak and XP**\n` +
    `Post one progress photo a day in ${mention('progress')}. It counts for your streak and earns **15–25 XP once a day**. Chat gives no XP.\n` +
    `Miss a day and your streak is held for 7 days — one photo in that week continues it. After the week it restarts at Day 1. Your best streak stays saved.\n` +
    `Your streak day follows your own timezone, read from the country you picked when you joined.\n\n` +
    `**Ranks**\n` +
    `Rank rises directly with total XP: **E** start · **D** 1,150 · **C** 7,030 · **B** 33,925 · **A** 126,825 · **S** 386,080 · **SS** 1,192,550. Rank-ups land in ${mention('ranks')}.\n` +
    `\`/profile\` hunter card · \`/leaderboard\` top XP · \`/streak\` your streak · \`/help\` all commands.\n\n` +
    `**Help, partner, bump**\n` +
    `Post in ${mention('help')} — the bot follows up and brings **@mentor** help if you still need it. Post in ${mention('partner')} to find a partner; the bot checks in and matches you. Bump and vote in ${mention('bump')} to help Desire grow.\n\n` +
    `**Roles**\n` +
    `**@mentor** — 10 helpful replies in ${mention('help')}. **@partner guide** — 10 contributions in ${mention('partner')}. **@supporter** — 5 bumps, or 50 help replies + 3 resource posts in ${mention('resources')}.\n\n` +
    `Get a little better every day.`;
}
