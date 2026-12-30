// Shared Desire look: dark embed, Desire author + logo, divider lines,
// blank-line spacing, » bullets, no ugly bot footer, no emoji in titles.
// Pure helpers (no discord.js) so tests stay light.
export const SEP = '━'.repeat(12);
export const EMBED_COLOR = 0x3A3D42;
// Image-card embeds (da, 2026-12-30): every embed color matches
// ITS OWN picture — sampled from each panel/banner image
// (dominant rich cluster, brightness lifted so it reads as an
// embed stripe, hue/saturation kept from the artwork).
export const PANEL_COLORS = {
  welcome: 0x8C6451, quest: 0x8C725E, questList: 0x8C7667,
  rankUp: 0x8C7871, levelUp: 0x8C8070, streak: 0x8C7365,
  shop: 0x8C816A, guildInfo: 0x8C7D74, topGuilds: 0x8C766E,
  leaderboard: 0x73768C, supporter: 0x8C6C64, help: 0xD49955,
  stats: 0x6A748C, coins: 0x8C4D21, bump: 0x6D708C,
  intro: 0x8C6A52, progress: 0x7B748C, guildInvite: 0x8C7269, guildMembers: 0x8C837E,
  cmds: 0x8C7D75, advice: 0x8C7461, helpForum: 0x8D7B6F,
  resources: 0x8C725F, partner: 0x8C7F71,
  // Purple quest-frame cards (profile edit, guide/server map).
  frame: 0x49028C,
};
// Entrance embed stays grey — its image is grey (da, 2026-12-30).
export const ENTRANCE_EMBED_COLOR = 0x808080;
export const AUTHOR = 'Desire';

// Text progress bar, e.g. progressBar(3,10) -> '▰▰▰▱▱▱▱▱▱▱'
export function progressBar(done, total, width = 12) {
  if (!total || total <= 0) return '▱'.repeat(width);
  const filled = Math.max(0, Math.min(width, Math.round((done / total) * width)));
  return '▰'.repeat(filled) + '▱'.repeat(width - filled);
}
export const pct = (done, total) => total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;

// Strip leading emoji/symbols from a title: da rule — no emoji in embed
// title or first line. Meaningful emoji belong on section lines only.
const LEADING_EMOJI = /^[\s\p{Extended_Pictographic}\uFE0F\u200D]+/u;
export const cleanTitle = (title) =>
  String(title || '').replace(LEADING_EMOJI, '').trim() || 'Desire';

// » bullets, blank line between points so it reads well on a phone.
export const bullets = (lines) =>
  (lines || []).filter(Boolean).map(l => `» ${l}`).join('\n\n');

// One section: bold heading, blank line, body. Sections join with a
// divider line and blank lines around it.
export const section = (heading, body) =>
  heading ? `**${heading}**\n\n${body}` : body;
export const joinSections = (sections) =>
  (sections || []).filter(Boolean).join(`\n\n${SEP}\n\n`);
// Standard polished body: divider, then sections, then closing divider.
export const polishedBody = (sections) => {
  const body = joinSections(sections);
  return body ? `${SEP}\n\n${body}\n\n${SEP}` : SEP;
};

// Field helper: aligned inline fields, values never empty.
export const field = (name, value, inline = true) =>
  ({ name: cleanTitle(name), value: String(value ?? '—') || '—', inline });
// Masked blue link; plain label when no real URL is known.
export const maskLink = (label, url) => url ? `[${label}](${url})` : label;
// Leaderboard rows with blank-line spacing (phone-readable).
export const rankLines = (rows) =>
  (rows || []).map((r, i) => `**${i + 1}.** ${r}`).join('\n\n');

// Button specs (pure): helpers turn these into discord.js rows.
// kind 'link' needs url; kind 'action' needs customId. Every action
// customId must have a handler — tests assert the registry below.
export const UI_BUTTONS = {
  guide: 'rules:guide',
  map: 'rules:map',
  streak: (userId) => `ui:streak:${userId}`,
  leaderboard: 'ui:leaderboard',
  profile: (userId) => `ui:profile:${userId}`,
};
export const actionButton = (customId, label, style = 'Secondary', disabled = false) =>
  ({ kind: 'action', customId, label, style, disabled: !!disabled });
// Select-menu spec: one menu per row, options capped at Discord's 25.
export const selectMenu = (customId, placeholder, options) =>
  ({ kind: 'select', customId, placeholder, options: (options || []).slice(0, 25) });
export const linkButton = (label, url) =>
  url ? { kind: 'link', label, url } : null;
// Channel link button from a resolved channel id; null when unknown so
// no dead/wrong link is ever rendered.
export const channelButton = (label, guildId, channelId) =>
  guildId && channelId
    ? linkButton(label, `https://discord.com/channels/${guildId}/${channelId}`)
    : null;
export const buttonRow = (specs) => (specs || []).filter(Boolean).slice(0, 5);

// One empty-state shape everywhere (audit 154): what is empty,
// then the exact next step. Commands pass their own two lines;
// the format never drifts per command again.
export const emptyState = (what, next) =>
  `${SEP}\n\n**${what}**\n\n» Next step: ${next}\n\n${SEP}`;
