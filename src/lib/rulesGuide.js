// Rules buttons content: server map + guide, built from the real
// structure so channel names never drift. Pure helpers for tests.
import { STRUCTURE } from './structure.js';

export const RULES_BUTTONS = { map: 'rules:map', guide: 'rules:guide', ticket: 'rules:ticket' };

// mention(key) -> '<#id>' or '#name' fallback (voice channels too).
const PURPOSE = {
  entrance: 'start here — rules, server map and guide',
  quest: 'your daily quest list lands here with your name',
  guild: 'guild invites land here — make a group with friends and level up together',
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

// Guide (da trim, 2026-12-30) = the daily quest system in full
// (it lives here, not as a morning embed in #quest), help/partner/
// bump as-is, all member slash commands, what posting earns,
// helper/supporter roles + ranks.
// Text embed only — no photo/card. No level-role or member-role text.
// Same visual style as the server map: bold heading, blank-line spacing,
// divider between sections. (The map already explains the channels.)
export function guideText(mention, SEP) {
  return `${SEP}\n\n` +
    `**daily quest — how Desire works**\n\n` +
    `⚔️ **Start:** first time, \`/quest\` in ${mention('cmds')} — tap as many goals as you like (the card stays open, tap again to remove one), then **Start quest** and today's quest arrives right away. After that, \`/quest\` shows today's list any time, and \`/quest-list\` changes your goals — new picks start from the **next quest that has not started yet** — a list already started never changes.\n\n` +
    `🌅 **Every morning** your one quest card lands in ${mention('quest')} with your name. **More goals picked = more tasks** (4 up to 8) — a body task, tasks from your picked goals, and one server task; each task gets shorter as the list grows, so the day stays doable. Total load matches your rank — **E** is about 1.5 hours across the whole list, higher ranks ask more, **SS** about 6 hours in total — and tasks rotate, so you do not get the same task day after day.\n\n` +
    `📸 **Proof:** post a proof photo in ${mention('progress')} for each task — **no proof, no XP**. Add a caption naming the task (like "study") and that exact task ticks off. Each finished task pays part of the reward right away, and finishing the whole list pays a completion bonus — **+50 XP and +20 coins** in total for a 4-task list, more for longer lists. Miss the whole list: **-20 XP** once, no shame — doing even one task avoids it, and a new list comes tomorrow. The quest day resets at **midnight IST** (India time), with a **2-hour grace window**: proof posted before 2 AM IST still counts for the previous day's unfinished list.\n\n` +
    `⭐ **Progress XP:** a progress photo earns **15–25 XP** and counts for your streak, but progress photos can level you up only **once a day** — after that they give no XP until tomorrow (your streak still counts, and quest XP still pays). Chat gives no XP.\n\n` +
    `🪙 **Coins:** quest tasks and completion bonus, bump +10, vote +15. You start with 50 coins. Spend them in \`/coins shop\` on hunter-card perks — bio, title, colour, ring, photo and prestige stars. Bought once, editing is free with \`/profile edit\`; see your card any time with \`/profile show\`.\n\n` +
    `🏰 **Guild:** \`/guild create\` — make a group with friends and level up together.\n\n` +
    `${SEP}\n\n` +
    `**help, partner, bump and mentions**\n\n` +
    `🆘 **Help**\n\n` +
    `Post in ${mention('help')}. After 2 days, the bot asks if it is resolved.\n\n` +
    `**Yes** — the post closes. **No** — the bot asks if you still need help.\n\n` +
    `**Yes** — it mentions 2–3 helpers, online first, best match first. **No** — it waits 7 days and asks again.\n\n` +
    `No reply for 7 days — the post closes.\n\n` +
    `${SEP}\n\n` +
    `🤝 **Partner**\n\n` +
    `Post in ${mention('partner')} and you get the **@looking for partner** role. After 2 days, the bot asks if you are still looking.\n\n` +
    `**Yes** — it mentions people who selected looking for a partner in onboarding, online first, best match first. Nobody matching? You join the **partner waitlist** and get mentioned when a new partner search appears. **No** — your role is removed and the post closes.\n\n` +
    `Found one sooner? Use \`/partner found\` — role off, post closed. No reply for 7 days — the post closes, but your role stays.\n\n` +
    `${SEP}\n\n` +
    `🤍 **Bump and supporter**\n\n` +
    `Use \`/bump\` in ${mention('bump')}. Bump 5 times and the bot gives you supporter.\n\n` +
    `Vote on Top.gg from ${mention('bump')} to help Desire grow.\n\n` +
    `${SEP}\n\n` +
    `**features & commands**\n\n` +
    `Slash commands live in ${mention('cmds')}.\n\n` +
    `⚔️ \`/quest\` — today's quest list (first time: pick as many goals as you like, then Start quest). \`/quest-list\` — change your goals; new picks start from the next quest that has not started.\n\n` +
    `🪪 \`/profile show [user]\` — hunter card: rank, level, streak, coins, guild. \`/profile edit\` — edit the card perks you bought, free.\n\n` +
    `🪙 \`/coins balance\` — your coins. \`/coins shop\` — card perks to buy. \`/coins buy\` — buy a perk.\n\n` +
    `🏰 \`/guild create\` · \`/guild join\` · \`/guild leave\` · \`/guild info\` · \`/guild invite\` — group with friends, level up together.\n\n` +
    `🏆 \`/leaderboard\` — top members by XP. \`/streak show [user]\` — progress streak. \`/streak leaderboard\` — top streaks.\n\n` +
    `🤝 \`/partner looking\` · \`/partner found\` — accountability partner role on/off. \`/supporter\` — your supporter progress.\n\n` +
    `🆘 \`/report\` — private support ticket. 🌐 \`/translate\` — translate text to English (only you see it), or right-click a message → Apps → **Translate to English**.\n\n` +
    `🧭 \`/help\` — all commands. \`/ping\` · \`/stats\` — bot latency and stats.\n\n` +
    `🎧 Music is paused for now: \`/play\` · \`/skip\` · \`/stop\` · \`/pause\` · \`/resume\` · \`/queue\` · \`/volume\` · \`/nowplaying\` · \`/loop\` · \`/shuffle\`.\n\n` +
    `${SEP}\n\n` +
    `**what posting earns you**\n\n` +
    `📸 ${mention('progress')} — post a progress photo: that day counts for your **streak**, and you earn XP. Text-only posts do not count for the streak.\n\n` +
    `🆘 ${mention('help')} — reply and help others: **10 helpful replies** earn the **@help helper** role. 50 help replies go toward supporter.\n\n` +
    `📚 ${mention('resources')} — share free guides and courses by name and details (no links — links only in ${mention('promotion')}): **10 shares** earn the **@resources helper** role, and 3 posts go toward supporter.\n\n` +
    `🤝 ${mention('partner')} — post what you are working on and support others: **10 contributions** earn the **@partner helper** role.\n\n` +
    `🚀 ${mention('bump')} — **5 successful bumps** earn the **@supporter** role.\n\n` +
    `💬 ${mention('chat')} and ${mention('intro')} — talking and introducing yourself give no XP. XP comes from progress photos and quest rewards only. ${mention('advice')} is for discussion and second opinions — it does not count for the streak.\n\n` +
    `${SEP}\n\n` +
    `**roles & ranks**\n\n` +
    `🛟 **Helper roles** — @help helper, @resources helper and @partner helper for 10 real contributions in that forum. Helpers get mentioned when someone still needs help.\n\n` +
    `💛 **@supporter** — 5 successful bumps in ${mention('bump')}, or 50 help replies plus 3 resource posts. Check progress with \`/supporter\`.\n\n` +
    `⭐ **Ranks** — everyone starts at **Rank E**. XP from progress photos and quest rewards raises your level, and your rank rises with it: **D** at level 5, **C** at 12, **B** at 23, **A** at 38, **S** at 57, **SS** at 85. **SS** is the top rank; your level keeps rising after it, and prestige stars show as **SS★** beside it. Level rises with XP, hunter rank rises at set levels, and leaderboard # is your position, not your hunter rank. Your rank shows on your hunter card and in your nickname, level ups land in ${mention('lvl')}, and rank ups are announced in ${mention('ranks')} with your rank-up card.\n\n` +
    `${SEP}\n\nGet a little better every day.`;
}
