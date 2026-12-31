// Clean log routing: one event, one log message, one correct channel.
// Pure helpers (no discord.js) so the routing matrix is testable.
import { SEP } from './ui.js';

// Kept staff channels. Everything else staff-side is obsolete.
export const KEPT_LOG_CHANNELS = [
  'mod-logs', 'message-logs', 'join-logs', 'voice-logs', 'bot-logs', 'transcripts', 'storage',
];
// Deleted on boot (exact names, staff category only): general #logs was
// a duplicate of the split logs, #report duplicated mod-logs ticket
// summaries. #storage is kept (da: "storage rakh lena").
export const OBSOLETE_CHANNELS = ['logs', 'report'];

// Event -> log kind. Automod actions (invite/link/spam/flood/repeat)
// are moderation: mod-logs with the deleted content snippet, and the
// ordinary message-delete log is suppressed for that same message.
export const LOG_ROUTES = {
  ban: 'mod', unban: 'mod', kick: 'mod', timeout: 'mod', untimeout: 'mod',
  warn: 'mod', 'warnings cleared': 'mod', purge: 'mod', slowmode: 'mod',
  lock: 'mod', unlock: 'mod', announcement: 'mod', 'automod flag': 'mod',
  'ticket opened': 'mod', 'ticket claimed': 'mod', 'ticket closed': 'mod',
  'XP changed by admin': 'mod', 'role earned': 'mod', 'supporter earned': 'mod',
  'message deleted': 'message', 'message edited': 'message',
  'member joined': 'join', 'member left': 'join',
  'member joined (catch-up)': 'join', 'auto member role failed': 'join',
  'voice joined': 'voice', 'voice left': 'voice', 'voice moved': 'voice',
  'Desire bot setup': 'bot', 'offline catch-up': 'bot', 'command error': 'bot',
  'level role sync failed': 'bot', 'levels seeded from roles': 'bot',
  'forum prompt forced': 'bot', 'welcome test': 'bot', 'leave test': 'bot',
  'obsolete channels removed': 'bot', 'transcript failed': 'bot',
};
export const routeFor = (event) => LOG_ROUTES[event] || 'bot';
export const LOG_KIND_CHANNEL = {
  mod: 'mod-logs', message: 'message-logs', join: 'join-logs',
  voice: 'voice-logs', bot: 'bot-logs', transcripts: 'transcripts',
};

// Boot cleanup guard: only exact obsolete names, only inside the staff
// category, never a ticket channel, never a kept channel.
export function isObsoleteStaffChannel(channel, staffCategoryId) {
  if (!channel || !staffCategoryId) return false;
  if (channel.parentId !== staffCategoryId) return false;
  const name = String(channel.name || '').toLowerCase();
  if (KEPT_LOG_CHANNELS.includes(name)) return false;
  if (name.startsWith('ticket-')) return false;
  return OBSOLETE_CHANNELS.includes(name);
}

// Automod-deleted messages must not also land in #message-logs. The
// automod module marks ids here; the delete logger checks and skips.
export class AutomodDeleteGuard {
  constructor({ ttlMs = 60_000, max = 500 } = {}) {
    this.map = new Map(); this.ttlMs = ttlMs; this.max = max;
  }
  mark(id, now = Date.now()) {
    if (!id) return;
    this.map.set(id, now);
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value);
  }
  // True (and consumes the mark) when this delete was an automod action.
  consume(id, now = Date.now()) {
    const at = this.map.get(id);
    if (at == null) return false;
    this.map.delete(id);
    return now - at <= this.ttlMs;
  }
}

// ---- Ticket transcripts -------------------------------------------------
const clean = (s) => String(s ?? '')
  .replace(/<@[!&]?\d+>/g, '@mention')
  .replace(/@(everyone|here)\b/g, '@ $1');

// messages: [{author, content, attachments:[url], embeds:n, system}]
// in chronological order. Returns plain-text transcript lines.
export function transcriptLines(messages) {
  const lines = [];
  for (const m of messages || []) {
    const parts = [];
    if (m.content) parts.push(clean(m.content));
    for (const url of m.attachments || []) parts.push(`[attachment] ${url}`);
    if (m.embeds) parts.push(`[embed x${m.embeds}]`);
    if (!parts.length) parts.push('[no text]');
    lines.push(`${m.author || 'member'}: ${parts.join(' ')}`);
  }
  return lines.length ? lines : ['(no messages in this ticket)'];
}

export function transcriptHeader({ SEP: sep = SEP, ticketName, ownerName,
  claimedByName, closedByName, reason, status = 'Closed', count }) {
  return `${sep}\n\n` +
    `**Ticket** — ${clean(ticketName)}\n\n` +
    `**Opened by** — ${clean(ownerName)}\n\n` +
    (claimedByName ? `**Claimed by** — ${clean(claimedByName)}\n\n` : '') +
    (closedByName ? `**Closed by** — ${clean(closedByName)}\n\n` : '') +
    `**Status** — ${status}\n\n` +
    `**Reason** — ${clean(reason || 'no reason given')}\n\n` +
    `**Messages saved** — ${count}\n\n${sep}`;
}

// Short transcripts ride in embed/code chunks; long ones go as a .txt
// attachment so nothing is lost to Discord limits.
export const TRANSCRIPT_EMBED_LIMIT = 3500;
export function transcriptPlan(messages) {
  const text = transcriptLines(messages).join('\n');
  if (text.length <= TRANSCRIPT_EMBED_LIMIT) {
    const chunks = [];
    let cur = '';
    for (const line of text.split('\n')) {
      const piece = line.length > 1800 ? line.slice(0, 1800) + '…' : line;
      if (cur && cur.length + piece.length + 1 > 1800) { chunks.push(cur); cur = piece; }
      else cur = cur ? `${cur}\n${piece}` : piece;
    }
    if (cur) chunks.push(cur);
    return { mode: 'embed', text, chunks };
  }
  return { mode: 'file', text, chunks: [] };
}
export const transcriptFileName = (ticketName) =>
  `${String(ticketName || 'ticket').toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'ticket'}-transcript.txt`;
