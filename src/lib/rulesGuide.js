// Rules buttons content: server map + guide, built from the real
// structure so channel names never drift. Pure helpers for tests.
import { STRUCTURE } from './structure.js';

export const RULES_BUTTONS = { map: 'rules:map', guide: 'rules:guide', ticket: 'rules:ticket' };

// mention(key) -> '<#id>' or '#name' fallback (voice channels too).
const PURPOSE = {
  entrance: 'rules + start here',
  quest: 'your daily quest',
  news: 'server updates',
  intro: 'introduce yourself',
  ranks: 'rank-up announcements',
  bump: 'bump + vote, help Desire grow',
  chat: 'talk here',
  cmds: 'bot commands — try /help',
  advice: 'advice and second opinions',
  progress: 'proof photos — XP + streak',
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

// Guide (da rewrite 2026-12-31): new server only — 11 commands,
// 8 goals, XP-only, rank from XP. Short text embed, no image
// repeating it. Map explains channels; guide explains the game.
export function guideText(mention, SEP) {
  return `**Daily quest**\n` +
    `Your goals — **study, workout, business, coding, reading, habits, language, art** — build your daily tasks (4–8). They stay locked; staff can change them via a ticket (\`/report\`).\n` +
    `Your quest lands in ${mention('quest')} every morning. \`/quest\` in ${mention('cmds')} shows it any time.\n` +
    `**No proof, no XP** — post a proof photo per task in ${mention('progress')}, caption it with the task name, and it ticks off. Finishing the whole list pays a completion bonus (**+50 XP** for 4 tasks, more for longer). Miss everything: **-20 XP** — one task avoids it. Reset is midnight in your timezone (set it once with `/quest` and pick your timezone; India time until then); proof before 2 AM your time still counts.\n\n` +
    `**XP and ranks**\n` +
    `A progress photo earns **15–25 XP once a day** and counts for your streak. Chat gives no XP.\n` +
    `Rank rises directly with total XP: **E** start · **D** 1,150 · **C** 7,030 · **B** 33,925 · **A** 126,825 · **S** 386,080 · **SS** 1,192,550. Rank-ups land in ${mention('ranks')}.\n` +
    `\`/profile\` hunter card · \`/leaderboard\` top XP · \`/streak\` your streak · \`/help\` all commands.\n\n` +
    `**Help, partner, bump**\n` +
    `Post in ${mention('help')} — the bot follows up and brings **@mentor** help if you still need it. Post in ${mention('partner')} to find a partner; the bot checks in and matches you. Bump and vote in ${mention('bump')} to help Desire grow.\n\n` +
    `**Roles**\n` +
    `**@mentor** — 10 helpful replies in ${mention('help')}. **@partner guide** — 10 contributions in ${mention('partner')}. **@supporter** — 5 bumps, or 50 help replies + 3 resource posts in ${mention('resources')}.\n\n` +
    `Get a little better every day.`;
}
