import { readFileSync, writeFileSync, mkdirSync, renameSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { applySettingsFile, serializeSettings } from './lib/settings.js';
import { logger } from './lib/logger.js';

// Owner settings saved by /setup. Env vars only seed the first boot;
// whatever the owner sets in Discord wins and is stored here.
const FILE = process.env.CONFIG_FILE || 'data/config.json';
export function loadSettings(config) {
  try {
    if (existsSync(FILE)) applySettingsFile(config, JSON.parse(readFileSync(FILE, 'utf8')));
  } catch (e) { logger.error('bot', 'config load failed, using env/defaults:', e.message); }
  return config;
}
export function persistSettings(config) {
  try {
    mkdirSync(dirname(FILE), { recursive: true });
    writeFileSync(FILE + '.tmp', JSON.stringify(serializeSettings(config), null, 2));
    renameSync(FILE + '.tmp', FILE);
    return true;
  } catch (e) { logger.error('config-save-failed', 'config save failed', e.message); return false; }
}
