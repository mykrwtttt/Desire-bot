// Clean log routing: one event, one log message, one correct channel.
// Pure helpers (no discord.js) so the routing matrix is testable.
// Only three log channels remain (da, 2026-12-31): mod, join and bot
// logs. Message/voice logs and ticket transcripts are removed;
// #storage stays as private staff storage.

// Kept staff channels.
export const KEPT_LOG_CHANNELS = ['mod-logs', 'join-logs', 'bot-logs', 'storage'];

// Event -> log kind. Automod actions (invite/link/spam/flood/repeat)
// are moderation: mod-logs with the deleted content snippet.
export const LOG_ROUTES = {
  ban: 'mod', unban: 'mod', timeout: 'mod', 'timeout removed': 'mod',
  warn: 'mod', 'warnings cleared': 'mod', 'automod flag': 'mod',
  'ticket opened': 'mod', 'ticket claimed': 'mod', 'ticket closed': 'mod',
  'XP changed by admin': 'mod', 'quest goals changed': 'mod', 'role earned': 'mod', 'supporter earned': 'mod',
  'member joined': 'join', 'member left': 'join',
  'member joined (catch-up)': 'join', 'auto member role failed': 'join',
  'Desire bot setup': 'bot', 'offline catch-up': 'bot', 'command error': 'bot',
};
export const routeFor = (event) => LOG_ROUTES[event] || 'bot';
export const LOG_KIND_CHANNEL = {
  mod: 'mod-logs', join: 'join-logs', bot: 'bot-logs',
};
