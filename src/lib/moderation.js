// Pure helpers for moderation/utility commands + sticky loop guard.
// No discord.js import here so tests stay light.

export const PREFIX = '!';
// DISBOARD app/bot id — the only other bot whose messages may trigger a
// sticky repost (its bump reply in #bump). Every other bot/webhook is
// ignored, so two sticky bots can never loop each other.
export const DISBOARD_BOT_ID = '302050872383242240';
export const STICKY_MIN_INTERVAL_MS = 10_000;

// Should a message trigger a sticky repost?
// msg: { authorId, authorBot, webhookId, channelId }
// lastRefreshAt: ms timestamp of last sticky post in that channel (0 = never)
export function stickyShouldRepost(msg, selfId, lastRefreshAt = 0, now = Date.now()) {
  if (!msg || msg.authorId === selfId) return false;      // own messages: never
  if (msg.webhookId) return false;                          // webhooks (Discohook etc.): never
  if (msg.authorBot && msg.authorId !== DISBOARD_BOT_ID) return false; // other bots: never
  if (now - lastRefreshAt < STICKY_MIN_INTERVAL_MS) return false;      // cooldown: anti-loop
  return true;
}

// "10m", "1h", "7d", "30s", plain number = minutes. Returns ms or null.
export function parseDuration(input) {
  if (input == null) return null;
  const s = String(input).trim().toLowerCase();
  const m = s.match(/^(\d+(?:\.\d+)?)\s*(s|sec|m|min|h|hr|d|day|w)?$/);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = { s: 1e3, sec: 1e3, m: 60e3, min: 60e3, h: 3600e3, hr: 3600e3, d: 86400e3, day: 86400e3, w: 604800e3 }[m[2] || 'm'];
  const ms = Math.round(n * unit);
  return ms > 0 ? ms : null;
}
export const MAX_TIMEOUT_MS = 28 * 86400e3; // Discord timeout cap

export function formatUptime(sec) {
  sec = Math.floor(sec);
  const d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600),
    m = Math.floor(sec % 3600 / 60), s = sec % 60;
  return [d && `${d}d`, h && `${h}h`, m && `${m}m`, `${s}s`].filter(Boolean).join(' ');
}

// Purge plan: how many fetch batches of 100 for `amount` (cap 1000).
export const PURGE_MAX = 1000;
export const PURGE_OLD_INDIVIDUAL_CAP = 100; // >14d messages deleted one-by-one, capped
export function purgeBatches(amount) {
  const n = Math.max(0, Math.min(PURGE_MAX, Math.floor(amount) || 0));
  const batches = [];
  for (let left = n; left > 0; left -= 100) batches.push(Math.min(100, left));
  return batches;
}

export const HELP_GROUPS = [
  ['Desire', [
    '/daily — today\'s quote + task',
    '/rank [user] — level, XP, rank card',
    '/profile [user] — level, streak, supporter, helper roles, bumps',
    '/leaderboard — top members by XP',
    '/partner looking|found — looking-for-partner role on/off (found also closes your partner posts)',
    '/supporter — supporter progress',
    '/report [reason] — private support ticket (do not ping staff inside it)',
    '/streak show [user] · /streak leaderboard — progress streak',
    '/translate <text> — translate to English (only you see it); or right-click a message → Apps → Translate to English',
  ]],
  ['Music — paused for now (working on it)', [
    '/play <song or YouTube link> — play / queue',
    '/skip · /stop · /pause · /resume',
    '/queue — show the queue',
    '/volume <0-150> — volume',
    '/nowplaying · /loop <off|track|queue> · /shuffle',
    'prefix also works: !play, !skip, !stop, !queue, !pause, !resume, !volume',
  ]],
  ['Utility', [
    '/ping — bot latency',
    '/stats — uptime, memory, CPU load, members',
    '/help — this list',
    'prefix: !ping, !stats, !help',
  ]],
  ['Moderation (mod/admin only)', [
    '/purge <amount> [user] [bots] — clear messages (max 1000, batches of 100)',
    '/ban <user> [reason] [delete-days] · /kick <user> [reason]',
    '/timeout <user> <duration> [reason] — 10m, 1h, 7d',
    '/untimeout <user> · /warn <user> [reason]',
    '/xp add|remove|set <user> <amount> — admin only',
    '/setlevel <user> <level> — admin only',
    '/welcome-test [user] · /leave-test [user] — admin only, simulate join/leave message',
    '/partner-test · /support-test — staff only, force the partner/help prompt now (mode:test previews); timers reset from the forced prompt',
    '/warnings show|clear <user> — staff only, warning history',
    '/announce <message> [channel] [ping:none|updates] — staff only, announcement embed (default #news)',
    '/slowmode <seconds> · /lock · /unlock',
    'prefix: !purge 100, !purge bots 100, !ban @user reason, !kick, !timeout @user 1h, !warn, !slowmode 5, !lock, !unlock',
  ]],
];
export const helpText = (sep) =>
  HELP_GROUPS.map(([title, lines]) =>
    `**${title}**\n\n${lines.map(l => `» ${l}`).join('\n\n')}`).join(`\n\n${sep}\n\n`) +
  `\n\n${sep}\n\nPrefix is \`${PREFIX}\` · slash commands in #cmds, moderation commands in any channel.`;

// Field values keep one command per line (field limit 1024) but every
// line is a » bullet; groups are separated by the field headings.
export const helpFields = () => [
  ...HELP_GROUPS.map(([name, lines]) => ({
    name, value: lines.map(l => `» ${l}`).join('\n').slice(0, 1024) })),
  { name: 'Note', value: `Prefix is \`${PREFIX}\` · slash commands in #cmds, moderation commands in any channel.` },
];
