// Runtime half of the no-cookie YouTube setup (see lib/ytdlp.js):
//   - spawns the bundled bgutil PO-token provider (bin/bgutil-pot,
//     fetched by scripts/fetch-ytdlp.mjs on postinstall) on
//     127.0.0.1:4416 and keeps it alive (bounded restarts);
//   - checks for a yt-dlp nightly update at startup when the standalone
//     binary is present and writable.
// Everything here is non-fatal: if the provider or update fails, music
// still runs on the client ladder alone. Failures are reported through
// the onLog callback (music module routes them to #bot-logs).
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve, dirname, delimiter } from 'node:path';
import { POT_URL, PLUGIN_DIR, jsRuntimeArg } from './ytdlp.js';
import { ytdlpCommand } from './ytdlpBin.js';

export const STANDALONE = 'bin/yt-dlp-standalone';
export const POT_BIN = 'bin/bgutil-pot';
const MAX_RESTARTS = 5;

let potProc = null;
let potReady = false;
let restarts = 0;
let onLog = () => {};
let started = false;
let readyPromise = Promise.resolve(false);
export const potReadyPromise = () => readyPromise;

// Ready means a real token came back from /get_pot, not just /ping:
// a provider can answer ping while BotGuard minting is broken, and
// yt-dlp then goes out tokenless and gets bot-checked.
export const potUrl = () =>
  potReady ? (process.env.POT_PROVIDER_URL || POT_URL) : null;
export const PROBE_CONTENT_BINDING = 'jNQXAC9IVRw'; // self-test video id
export const potProbeBody = () => ({ content_binding: PROBE_CONTENT_BINDING });
export function potTokenFrom(json) {
  const t = json?.po_token ?? json?.poToken ?? json?.token;
  return typeof t === 'string' && t.length >= 20 ? t : null;
}
export const stderrTail = (text, lines = 5) =>
  String(text || '').trim().split('\n').filter(Boolean).slice(-lines).join('\n');
// Absolute CLI path for the plugin + PATH env so any bgutil-pot
// lookup by name also succeeds (bin/ is not on PATH by default).
export const potCliPath = () => existsSync(POT_BIN) ? resolve(POT_BIN) : null;
// Always prepend bin/ (even before the binary check passes): the
// plugin's CLI provider looks bgutil-pot up by name in PATH, and a
// missing entry made it report unavailable / shadow HTTP. Dedupe so
// repeated spawns do not grow PATH.
export const potEnv = (env = process.env) => {
  const binDir = dirname(resolve(POT_BIN));
  const parts = [binDir, ...(env.PATH || '').split(delimiter).filter(x => x && x !== binDir)];
  return { ...env, PATH: parts.join(delimiter) };
};
export const pluginDir = () =>
  existsSync(`${PLUGIN_DIR}/bgutil-ytdlp-pot-provider/yt_dlp_plugins`) || existsSync(`${PLUGIN_DIR}/yt_dlp_plugins`) ? PLUGIN_DIR : null;
// Impersonation needs curl_cffi: standalone + pip[default] bundle it,
// the youtube-dl-exec zipapp does not. Ask the verified resolver.
export const canImpersonate = () => ytdlpCommand().impersonate;
// Bundled Deno (bin/deno, fetched by postinstall) is the supported JS
// runtime; Node 20 on Actions is below yt-dlp's Node >=22 floor.
export const DENO_BIN = 'bin/deno';
export const jsRuntime = () => jsRuntimeArg({
  denoPath: existsSync(DENO_BIN) ? resolve(DENO_BIN) : null,
  nodePath: process.execPath,
});

async function pingPot(base = POT_URL) {
  try {
    const r = await fetch(`${base}/ping`, { signal: AbortSignal.timeout(2_000) });
    return r.ok;
  } catch { return false; }
}

// Probe /get_pot with a content_binding; ready ONLY if a token returns.
// Retries with backoff (first mint can be slow / transiently fail) and
// returns the last error so the caller can log it with the stderr tail.
export async function probePot(base = POT_URL, fetchImpl = fetch, attempts = 3) {
  let lastErr = 'no attempt';
  for (let i = 1; i <= attempts; i++) {
    try {
      const r = await fetchImpl(`${base}/get_pot`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(potProbeBody()),
        signal: AbortSignal.timeout(30_000),
      });
      const json = await r.json().catch(() => null);
      if (r.ok && potTokenFrom(json)) return { ok: true, attempts: i };
      lastErr = `HTTP ${r.status}${json?.error ? `: ${String(json.error).slice(0, 200)}` : ' (no po_token in response)'}`;
    } catch (e) { lastErr = e.message; }
    if (i < attempts) await new Promise(r => setTimeout(r, 2_000 * i));
  }
  return { ok: false, attempts, error: lastErr };
}

async function waitReady(ms = 15_000, base = POT_URL) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await pingPot(base)) return probePot(base);
    await new Promise(r => setTimeout(r, 500));
  }
  return { ok: false, attempts: 0, error: `${base}/ping is not responding` };
}

function spawnPot() {
  potProc = spawn(POT_BIN, ['server', '--host', '127.0.0.1', '--port', '4416'],
    { stdio: ['ignore', 'pipe', 'pipe'] });
  let tail = '';
  const keep = d => { tail = (tail + d).slice(-4000); };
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
        `» exit ${code}${wasReady ? ' (was ready)' : ''}, restarts exhausted\n» stderr tail:\n» ${stderrTail(tail).split('\n').join('\n» ')}`);
    }
  });
  readyPromise = waitReady().then(res => {
    potReady = res.ok;
    if (res.ok) { restarts = 0; console.log('PO-token provider ready (token probe OK) on', POT_URL); }
    else onLog('PO-token provider not ready',
      `» /get_pot probe failed after ${res.attempts} attempt(s): ${res.error}\n» stderr tail:\n» ${stderrTail(tail).split('\n').join('\n» ') || '(empty)'}`);
    return res.ok;
  });
}


// Call once at bot startup. log(title, desc) -> #bot-logs.
export function startPotProvider(log) {
  if (started) return readyPromise;
  started = true;
  if (typeof log === 'function') onLog = log;
  // No self-update: --update-to nightly replaced the binary while
  // the self-test spawned it (zlib header corruption). postinstall
  // fetches latest, verified, on every deploy instead.
  if (process.env.POT_PROVIDER_URL) {
    const base = process.env.POT_PROVIDER_URL.replace(/\/$/, '');
    readyPromise = waitReady(15_000, base).then(res => {
      potReady = res.ok;
      if (res.ok) console.log('PO-token provider ready (token probe OK, external)', base);
      else onLog('PO-token provider not ready',
        `» external ${base} /get_pot probe failed after ${res.attempts} attempt(s): ${res.error}`);
      return res.ok;
    });
    return readyPromise;
  }
  if (!existsSync(POT_BIN)) {
    onLog('PO-token provider missing',
      '» bin/bgutil-pot not found (postinstall download failed?). Running on the client ladder only.');
    return;
  }
  spawnPot();
  return readyPromise;
}
