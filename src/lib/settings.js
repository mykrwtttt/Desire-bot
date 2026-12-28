// Pure settings definitions + apply/serialize logic (no fs, no discord.js,
// so tests stay light). Nothing server-specific is hardcoded: channel/role
// IDs start empty and are set by the owner with /setup, then saved to
// data/config.json. Name matching is only a convenience fallback until the
// owner picks the real channel/role in /setup.
export const CHANNEL_KEYS = ['cmds', 'mod-logs', 'join-logs', 'message-logs', 'voice-logs', 'bot-logs', 'transcripts', 'storage', 'lvl', 'help', 'resources', 'intro', 'progress', 'daily', 'bump', 'partner', 'chat', 'news', 'rules', 'welcome', 'lounge', 'focus', 'ticket-category'];
export const ROLE_KEYS = ['member', 'updates', 'supporter', 'lvl5', 'lvl10', 'mod', 'admin', 'bump'];
export const FEATURE_KEYS = ['welcome', 'logs', 'rules', 'streak', 'automod', 'supporter', 'levels', 'sticky', 'social', 'tickets', 'music', 'daily', 'moderation'];
// value key -> { config field, type, min/max for ints }
export const VALUE_DEFS = {
  'automod-delete': { field: 'automodDelete', type: 'bool' },
  'invite': { field: 'invite', type: 'string' },
  'owner-id': { field: 'ownerId', type: 'string' },
  'music-max-queue': { field: 'musicMaxQueue', type: 'int', min: 1, max: 500 },
  'music-idle-leave-sec': { field: 'musicIdleLeaveSec', type: 'int', min: 10, max: 3600 },
  'music-247': { field: 'music247', type: 'bool' },
  'supporter-help': { field: 'supporterHelpTarget', type: 'int', min: 1, max: 10000 },
  'supporter-learn': { field: 'supporterLearnTarget', type: 'int', min: 1, max: 1000 },
  'daily-xp': { field: 'dailyXp', type: 'int', min: 0, max: 1000 },
  'xp-cooldown-sec': { field: 'xpCooldownSec', type: 'int', min: 0, max: 3600 },
  'xp-min': { field: 'xpMin', type: 'int', min: 0, max: 1000 },
  'xp-max': { field: 'xpMax', type: 'int', min: 0, max: 1000 },
  'daily-hour': { field: 'dailyPostHourIST', type: 'int', min: 0, max: 23 },
  'welcome-text': { field: 'welcomeText', type: 'string' },
  'sticky-intro': { field: 'stickyIntroText', type: 'string' },
  'sticky-progress': { field: 'stickyProgressText', type: 'string' },
  'sticky-bump': { field: 'stickyBumpText', type: 'string' },
};
export const VALUE_KEYS = Object.keys(VALUE_DEFS);

export function parseValue(key, raw) {
  const def = VALUE_DEFS[key];
  if (!def) return { ok: false, error: `unknown setting: ${key}` };
  const s = String(raw ?? '').trim();
  if (def.type === 'bool') {
    if (/^(true|on|yes|1)$/i.test(s)) return { ok: true, value: true };
    if (/^(false|off|no|0)$/i.test(s)) return { ok: true, value: false };
    return { ok: false, error: `${key}: write true or false` };
  }
  if (def.type === 'int') {
    const n = Number(s);
    if (!Number.isInteger(n) || n < def.min || n > def.max)
      return { ok: false, error: `${key}: give a number between ${def.min} and ${def.max}` };
    return { ok: true, value: n };
  }
  if (!s) return { ok: false, error: `${key}: cannot be empty` };
  return { ok: true, value: s.slice(0, 1500) };
}

// Apply one /setup change to the live config object. Returns {ok} or {ok:false,error}.
export function applySetting(config, kind, key, value) {
  if (kind === 'channel') {
    if (!CHANNEL_KEYS.includes(key)) return { ok: false, error: `unknown channel setting: ${key}` };
    config.channels[key].id = value || '';
    return { ok: true };
  }
  if (kind === 'role') {
    if (!ROLE_KEYS.includes(key)) return { ok: false, error: `unknown role setting: ${key}` };
    config.roles[key].id = value || '';
    return { ok: true };
  }
  if (kind === 'feature') {
    if (!FEATURE_KEYS.includes(key)) return { ok: false, error: `unknown feature: ${key}` };
    const off = new Set(config.disabledFeatures);
    if (value) off.delete(key); else off.add(key);
    config.disabledFeatures = [...off];
    return { ok: true };
  }
  if (kind === 'value') {
    const parsed = parseValue(key, value);
    if (!parsed.ok) return parsed;
    config[VALUE_DEFS[key].field] = parsed.value;
    return { ok: true, value: parsed.value };
  }
  return { ok: false, error: `unknown kind: ${kind}` };
}

// Saved-file shape (data/config.json). Only set/non-default things are stored.
export function serializeSettings(config) {
  const out = { channels: {}, roles: {}, values: {}, features: {}, xpExclude: [...(config.xpExcludeIds || [])] };
  for (const k of CHANNEL_KEYS) if (config.channels[k]?.id) out.channels[k] = config.channels[k].id;
  for (const k of ROLE_KEYS) if (config.roles[k]?.id) out.roles[k] = config.roles[k].id;
  for (const [key, def] of Object.entries(VALUE_DEFS)) out.values[key] = config[def.field];
  for (const k of FEATURE_KEYS) out.features[k] = !config.disabledFeatures.includes(k);
  return out;
}
export function applySettingsFile(config, data = {}) {
  const legacy = { learn: 'resources', pic: 'progress' };
  for (const [k, id] of Object.entries(data.channels || {})) applySetting(config, 'channel', legacy[k] || k, id);
  for (const [k, id] of Object.entries(data.roles || {})) applySetting(config, 'role', k, id);
  for (const [k, v] of Object.entries(data.values || {})) {
    if (VALUE_DEFS[k]) config[VALUE_DEFS[k].field] = v;
  }
  for (const [k, on] of Object.entries(data.features || {})) applySetting(config, 'feature', k, !!on);
  if (Array.isArray(data.xpExclude)) config.xpExcludeIds = data.xpExclude.filter(Boolean);
  return config;
}
