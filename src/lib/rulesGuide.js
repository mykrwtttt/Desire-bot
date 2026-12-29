// Rules buttons content: server map + guide, built from the real
// structure so channel names never drift. Pure helpers for tests.
import { STRUCTURE } from './structure.js';

export const RULES_BUTTONS = { map: 'rules:map', guide: 'rules:guide', ticket: 'rules:ticket' };

// mention(key) -> '<#id>' or '#name' fallback (voice channels too).
const PURPOSE = {
  entrance: 'start here — rules, server map and guide',
  quest: 'your daily quest list lands here with your name',
  guilds: 'make a group with friends and level up together',
  news: 'server updates',
  intro: 'introduce yourself — name, goal, current problem',
  lvl: 'level ups land here',
  ranks: 'rank upgrades announced here, with your rank-up card',
  bump: 'bump the server and help Desire grow',
  chat: 'talk here — daily goals, wins, random thoughts',
  cmds: 'bot commands live here — try /help',
  advice: 'advice and second opinions — create a post',
  progress: 'post a progress photo — photos earn XP and count for the streak',
  help: 'help, advice and second opinions',
  resources: 'free resources, courses and guides — no links, links only in #promotion',
  partner: 'find your accountability partner',
  promotion: 'your server, social or project link — one post every 24 hours',
  lounge: 'voice — talk and chill together',
  focus: 'voice — silent work together, speaking is off on purpose',
};

export function serverMapText(mention, SEP) {
  const lines = STRUCTURE
    .filter((c) => c.category !== 'staff' && c.category !== 'tickets')
    .map((c) =>
      `**${c.category}**\n\n` +
      c.channels.map((ch) => `${mention(ch.name)} — ${PURPOSE[ch.name] || ch.topic}`).join('\n\n'))
    .join(`\n\n${SEP}\n\n`);
  return `${SEP}\n\n${lines}\n\n${SEP}`;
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

// Guide = features/commands + what posting in each channel earns.
// Same visual style as the server map: bold heading, blank-line spacing,
// divider between sections. (The map already explains the channels.)
export function guideText(mention, SEP) {
  return `${SEP}\n\n` +
    `**help, partner, bump and mentions**\n\n` +
    `🆘 **Help**\n\n` +
    `Post in ${mention('help')}. After 2 days, the bot asks if it is resolved.\n\n` +
    `**Yes** — the post closes. **No** — the bot asks if you still need help.\n\n` +
    `**Yes** — it mentions 2–3 helpers, online first, best match first. **No** — it waits 7 days and asks again.\n\n` +
    `No reply for 7 days — the post closes.\n\n` +
    `${SEP}\n\n` +
    `🤝 **Partner**\n\n` +
    `Post in ${mention('partner')} and you get the **@looking for partner** role. After 2 days, the bot asks if you are still looking.\n\n` +
    `**Yes** — it mentions people who selected looking for a partner in onboarding, online first, best match first. **No** — your role is removed and the post closes.\n\n` +
    `Found one sooner? Use \`/partner found\` — role off, post closed. No reply for 7 days — the post closes, but your role stays.\n\n` +
    `${SEP}\n\n` +
    `🤍 **Bump and supporter**\n\n` +
    `Use \`/bump\` in ${mention('bump')}. Bump 5 times and the bot gives you supporter.\n\n` +
    `Vote on Top.gg from ${mention('bump')} to help Desire grow.\n\n` +
    `${SEP}\n\n` +
    `**features & commands**\n\n` +
    `💡 **Advice** — create a post in ${mention('advice')} for advice and second opinions on study, fitness, habits or life. Be specific and kind. No links there — links only in #promotion.\n\n` +
    `📣 **Promotion** — share your server, social or project link in ${mention('promotion')} only. One post every 24 hours, no repeat spam, no scams. Links in every other channel are removed.\n\n` +
    `🔥 **Streak** — \`/streak show\` is your streak, \`/streak leaderboard\` is the top streaks. Only a photo in ${mention('progress')} on consecutive days counts. Text messages do not count, and neither do chat, help, resources or partner.\n\n` +
    `⭐ **Levels** — chat gives no XP. A progress photo in ${mention('progress')} earns 15–25 XP, and quest rewards give XP + coins. \`/profile\` shows your hunter card, level, rank, streak, coins and guild; \`/leaderboard\` shows the top members. Level ups land in ${mention('lvl')}.\n\n` +
    `🎧 **Music** — paused for now. \`/play\` in ${mention('cmds')} (for ${mention('lounge')}) will say it is being worked on.\n\n` +
    `🌐 **Translate** — do not understand a message? Right-click it → Apps → **Translate to English**, or use \`/translate\` with any text. Only you see the result, nothing in chat changes.\n\n` +
    `🆘 **Report** — \`/report\` opens a private support ticket with the staff. Use it for problems, reports or anything private. Inside the ticket, do not ping staff — support will reach out as fast as they can.\n\n` +
    `💛 **Supporter progress** — \`/supporter\` shows how close you are to the supporter role. Every command is listed by \`/help\` in ${mention('cmds')}.\n\n` +
    `${SEP}\n\n` +
    `**what posting earns you**\n\n` +
    `📸 ${mention('progress')} — post a progress photo: that day counts for your **streak**, and you earn XP. Text-only posts do not count for the streak.\n\n` +
    `🆘 ${mention('help')} — reply and help others: **10 helpful replies** earn the **@help helper** role. 50 help replies go toward supporter.\n\n` +
    `📚 ${mention('resources')} — share free guides and courses by name and details (no links — links only in ${mention('promotion')}): **10 shares** earn the **@resources helper** role, and 3 posts go toward supporter.\n\n` +
    `🤝 ${mention('partner')} — post what you are working on and support others: **10 contributions** earn the **@partner helper** role.\n\n` +
    `🚀 ${mention('bump')} — **5 successful bumps** earn the **@supporter** role.\n\n` +
    `💬 ${mention('chat')} and ${mention('intro')} — talking and introducing yourself give no XP. XP comes from progress photos and quest rewards only. ${mention('advice')} is for discussion and second opinions — it does not count for the streak.\n\n` +
    `${SEP}\n\n` +
    `**roles & perks**\n\n` +
    `🌱 **@member** — given automatically when you join.\n\n` +
    `⭐ **@lvl 5** — reach level 5: external emojis and stickers, attach files, embed links, threads, stream and soundboard.\n\n` +
    `⭐ **@lvl 10** — reach level 10: everything from lvl 5, plus private threads, change your nickname and priority speaker in voice.\n\n` +
    `💛 **@supporter** — 5 successful bumps in ${mention('bump')}, or 50 help replies plus 3 resource posts. Check progress with \`/supporter\`.\n\n` +
    `🛟 **Helper roles** — @help helper, @resources helper and @partner helper for 10 real contributions in that forum. Helpers get mentioned when someone still needs help.\n\n` +
    `${SEP}\n\nGet a little better every day.`;
}
