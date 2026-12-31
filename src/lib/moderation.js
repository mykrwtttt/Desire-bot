// Pure helpers for moderation commands + sticky loop guard.
// No discord.js import here so tests stay light.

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
