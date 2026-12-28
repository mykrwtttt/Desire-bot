// Runtime half of the no-cookie YouTube setup (see lib/ytdlp.js):
//   - spawns the bundled bgutil PO-token provider (bin/bgutil-pot,
//     fetched by scripts/fetch-ytdlp.mjs on postinstall) on
//     127.0.0.1:4416 and keeps it alive (bounded restarts);
//   - checks for a yt-dlp nightly update at startup when the standalone
//     binary is present and writable.
// Everything here is non-fatal: if the provider or update fails, music
// still runs on the client ladder alone. Failures are reported through
// the onLog callback (music module routes them to #bot-logs).
import { spawn, execFile } from 'node:child_process';
import { existsSync, accessSync, constants } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { POT_URL, PLUGIN_DIR } from './ytdlp.js';

export const STANDALONE = 'bin/yt-dlp-standalone';
export const POT_BIN = 'bin/bgutil-pot';
const MAX_RESTARTS = 5;

let potProc = null;
let potReady = false;
let restarts = 0;
let onLog = () => {};
let started = false;

export const potUrl = () =>
  process.env.POT_PROVIDER_URL || (potReady ? POT_URL : null);
// Absolute CLI path for the plugin + PATH env so any bgutil-pot
// lookup by name also succeeds (bin/ is not on PATH by default).
export const potCliPath = () => existsSync(POT_BIN) ? resolve(POT_BIN) : null;
export const potEnv = () => potCliPath()
  ? { ...process.env, PATH: `${dirname(resolve(POT_BIN))}:${process.env.PATH || ''}` }
  : process.env;
export const pluginDir = () =>
  existsSync(`${PLUGIN_DIR}/bgutil-ytdlp-pot-provider/yt_dlp_plugins`) || existsSync(`${PLUGIN_DIR}/yt_dlp_plugins`) ? PLUGIN_DIR : null;
// Standalone yt-dlp bundles curl_cffi, so chrome impersonation works;
// the youtube-dl-exec zipapp does not bundle it and would error.
export const canImpersonate = () => existsSync(STANDALONE);

async function pingPot() {
  try {
    const r = await fetch(`${POT_URL}/ping`, { signal: AbortSignal.timeout(2_000) });
    return r.ok;
  } catch { return false; }
}

async function waitReady(ms = 15_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await pingPot()) return true;
    await new Promise(r => setTimeout(r, 500));
  }
  return false;
}

function spawnPot() {
  potProc = spawn(POT_BIN, ['server', '--host', '127.0.0.1', '--port', '4416'],
    { stdio: ['ignore', 'pipe', 'pipe'] });
  let tail = '';
  const keep = d => { tail = (tail + d).slice(-400); };
  potProc.stdout.on('data', keep);
  potProc.stderr.on('data', keep);
  potProc.on('error', e => {
    potReady = false;
    onLog('PO-token provider failed', `» spawn: ${e.message}`);
  });
  potProc.on('close', code => {
    const wasReady = potReady;
    potReady = false; potProc = null;
    if (restarts < MAX_RESTARTS) {
      restarts++;
      setTimeout(spawnPot, 2_000 * restarts).unref?.();
    } else {
      onLog('PO-token provider down',
        `» exit ${code}${wasReady ? ' (was ready)' : ''}, restarts exhausted\n» ${tail.trim().split('\n').pop() || ''}`);
    }
  });
  waitReady().then(ok => {
    potReady = ok;
    if (ok) { restarts = 0; console.log('PO-token provider ready on', POT_URL); }
    else onLog('PO-token provider not ready', `» ${POT_URL}/ping is not responding\n» ${tail.trim().split('\n').pop() || ''}`);
  });
}

function updateYtdlp() {
  if (!existsSync(STANDALONE)) return;
  try { accessSync(STANDALONE, constants.W_OK); }
  catch { return; } // not writable: skip quietly, postinstall already latest
  execFile(STANDALONE, ['--update-to', 'nightly'],
    { timeout: 90_000 }, (e, stdout, stderr) => {
      const line = String(stdout || stderr || '').trim().split('\n').pop() || '';
      if (e) onLog('yt-dlp update failed', `» ${line || e.message}`);
      else console.log('yt-dlp update check:', line);
    });
}

// Call once at bot startup. log(title, desc) -> #bot-logs.
export function startPotProvider(log) {
  if (started) return;
  started = true;
  if (typeof log === 'function') onLog = log;
  updateYtdlp();
  if (process.env.POT_PROVIDER_URL) {
    console.log('PO-token provider: external', process.env.POT_PROVIDER_URL);
    return;
  }
  if (!existsSync(POT_BIN)) {
    onLog('PO-token provider missing',
      '» bin/bgutil-pot not found (postinstall download failed?). Running on the client ladder only.');
    return;
  }
  spawnPot();
}
