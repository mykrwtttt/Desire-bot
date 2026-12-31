// Mimu-style embed builder core (pure, no discord.js — tests stay light).
// Staff edit welcome / leave / greet templates with /embed; the saved
// template is what the bot sends automatically. One active template per
// type, stored in the bot store (db.embeds), no database needed.
export const EMBED_TYPES = ['welcome', 'leave', 'greet'];
export const isEmbedType = (t) => EMBED_TYPES.includes(t);

// Colour swatches staff can pick by name, or type any hex code.
export const COLOUR_PRESETS = {
  desire: 0x3a3d42, system: 0x2b6cb0, gold: 0xf1c40f, red: 0xc0392b,
  green: 0x27ae60, purple: 0x7d3c98, pink: 0xe91e63, white: 0xf5f5f5,
};
export function parseColour(input) {
  if (input == null || input === '') return null;
  if (typeof input === 'number' && Number.isFinite(input))
    return Math.max(0, Math.min(0xffffff, Math.trunc(input)));
  const s = String(input).trim().toLowerCase();
  if (s in COLOUR_PRESETS) return COLOUR_PRESETS[s];
  const hex = s.replace(/^#/, '');
  return /^[0-9a-f]{6}$/.test(hex) ? parseInt(hex, 16) : null;
}

// Mass mentions can never be saved into a template.
export const stripMassMentions = (s) =>
  String(s ?? '').replace(/@(everyone|here)\b/gi, '@ $1')
    .replace(/<@&\d+>/g, '@role');

const clean = (s, max) => stripMassMentions(s).slice(0, max).trim();
const isHttpUrl = (s) => {
  try { const u = new URL(String(s)); return u.protocol === 'https:' || u.protocol === 'http:'; }
  catch { return false; }
};
// Image fields: '' = none, 'banner' = built-in Solo Leveling banner,
// 'avatar' = the member's avatar (thumbnail), otherwise an http(s) link.
export const cleanImage = (s) => {
  const v = String(s ?? '').trim();
  if (!v || v === 'none') return '';
  if (v === 'banner' || v === 'avatar') return v;
  return isHttpUrl(v) ? v.slice(0, 1000) : '';
};
export const isImageUpload = (att) => !!att &&
  typeof att.contentType === 'string' && att.contentType.startsWith('image/') &&
  (att.size ?? 0) > 0 && att.size <= 8 * 1024 * 1024 && isHttpUrl(att.url);

export function cleanButtons(list) {
  return (Array.isArray(list) ? list : [])
    .map(b => ({ label: clean(b?.label, 80), url: String(b?.url ?? '').trim() }))
    .filter(b => b.label && isHttpUrl(b.url))
    .slice(0, 2);
}

// Normalise any staff input into a safe template. Unknown fields drop.
export function cleanTemplate(type, input = {}) {
  const d = defaultTemplate(type);
  const t = { ...d, ...(input && typeof input === 'object' ? input : {}) };
  return {
    title: clean(t.title, 256),
    description: clean(t.description, 4000),
    footer: clean(t.footer, 2048),
    author: clean(t.author, 256),
    color: parseColour(t.color) ?? d.color,
    image: cleanImage(t.image),
    thumbnail: cleanImage(t.thumbnail),
    buttons: cleanButtons(t.buttons),
  };
}

export function defaultTemplate(type) {
  if (type === 'leave') return {
    title: 'Player eliminated',
    description: '{username} has left {server}. {count} players remain.\n\n' +
      'The door stays open. Come back whenever you are ready to level up again.',
    footer: '', author: 'Desire', color: COLOUR_PRESETS.red,
    image: '', thumbnail: 'avatar',
    buttons: [{ label: 'Join again', url: 'https://discord.gg/ZUUQAH487w' }],
  };
  if (type === 'greet') return {
    title: 'System',
    description: 'Welcome, {user}. Your first quest is simple: write today\'s one ' +
      'small task, finish it today, and post your progress photo tonight to start your streak.',
    footer: '', author: 'Desire', color: COLOUR_PRESETS.system,
    image: '', thumbnail: 'avatar', buttons: [],
  };
  // welcome — banner says "Congratulations on becoming a Player", the
  // embed says welcome + first quest. No repeated text.
  return {
    title: 'Welcome to Desire',
    description: 'Your first quest is simple: write today\'s one small task in intro, ' +
      'finish it today, and post your progress photo tonight to start your streak.',
    footer: '', author: 'Desire', color: COLOUR_PRESETS.system,
    image: 'banner', thumbnail: '',
    buttons: [], // channel buttons (Start quest / Read rules) added live
  };
}

// Saved template for a type, or null when staff never saved one
// (callers then use their built-in default behaviour).
export function savedTemplate(db, type) {
  const t = db?.embeds?.[type];
  return t ? cleanTemplate(type, t) : null;
}
export function saveTemplate(db, type, template) {
  if (!isEmbedType(type)) return null;
  db.embeds ??= {};
  db.embeds[type] = cleanTemplate(type, template);
  return db.embeds[type];
}
export function resetTemplate(db, type) {
  if (!isEmbedType(type)) return false;
  if (db?.embeds) delete db.embeds[type];
  return true;
}

// Placeholders: {user} {username} {server} {count} {streak}
export function renderTemplate(template, vars = {}) {
  const fill = (s) => stripMassMentions(String(s ?? ''))
    .replaceAll('{user}', vars.user ?? '{user}')
    .replaceAll('{username}', vars.username ?? '{username}')
    .replaceAll('{server}', vars.server ?? '{server}')
    .replaceAll('{count}', String(vars.count ?? '{count}'))
    .replaceAll('{streak}', String(vars.streak ?? 0));
  return {
    ...template,
    title: fill(template.title), description: fill(template.description),
    footer: fill(template.footer), author: fill(template.author),
    buttons: (template.buttons || []).map(b => ({ ...b, label: fill(b.label) })),
  };
}
