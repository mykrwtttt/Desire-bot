// Runtime yt-dlp selection with corrupt-binary guard.
// Root cause of the zlib-header failure: the standalone PyInstaller
// binary on disk was truncated / replaced mid-run (the old startup
// `--update-to nightly` raced the self-test), so every spawn died
// extracting its payload. Now: verify once with --version, quarantine
// a corrupt standalone, and fall back to pip yt-dlp[default]
// (python3 -m yt_dlp, installed into bin/pylibs) — never retry a
// binary known to be corrupt.
import { spawnSync } from 'node:child_process';
import { existsSync, renameSync, mkdirSync } from 'node:fs';
import { resolve, delimiter } from 'node:path';
import { pickYtdlpCommand, isCorruptBinaryError } from './ytdlp.js';

export const STANDALONE = 'bin/yt-dlp-standalone';
export const PYLIBS = 'bin/pylibs';
const BUNDLED = 'node_modules/youtube-dl-exec/bin/yt-dlp';
let cached = null;

const versionOk = (cmd, prefix = [], env = process.env) => {
  try {
    const r = spawnSync(cmd, [...prefix, '--version'],
      { timeout: 30_000, encoding: 'utf8', env });
    return r.status === 0 && /\d{4}\.\d{2}\.\d{2}/.test(r.stdout || '')
      ? { ok: true, version: (r.stdout || '').trim() }
      : { ok: false, error: `${r.stderr || r.stdout || r.error?.message || `exit ${r.status}`}`.trim().split('\n').pop() };
  } catch (e) { return { ok: false, error: e.message }; }
};
export const pipEnv = (env = process.env) => ({
  ...env,
  PYTHONPATH: [resolve(PYLIBS), ...(env.PYTHONPATH || '').split(delimiter).filter(Boolean)].join(delimiter),
});
const pipOk = () => existsSync(`${PYLIBS}/yt_dlp`) && versionOk('python3', ['-m', 'yt_dlp'], pipEnv()).ok;

// pip install yt-dlp[default] into bin/pylibs (no venv, no sudo).
// [default] pulls curl_cffi so --impersonate chrome keeps working.
export function installPipYtdlp(log = () => {}) {
  mkdirSync(PYLIBS, { recursive: true });
  for (const args of [
    ['-m', 'pip', 'install', '--upgrade', '--target', PYLIBS, 'yt-dlp[default]'],
    ['-m', 'pip', 'install', '--upgrade', '--break-system-packages', '--target', PYLIBS, 'yt-dlp[default]'],
  ]) {
    const r = spawnSync('python3', args, { timeout: 180_000, encoding: 'utf8' });
    if (r.status === 0 && pipOk()) { log('yt-dlp pip fallback ready', '» python3 -m yt_dlp (yt-dlp[default])'); return true; }
    console.error('pip yt-dlp install failed:', (r.stderr || '').trim().split('\n').pop());
  }
  return false;
}

// Resolve (once, cached) how to spawn yt-dlp. log -> #bot-logs.
export function ytdlpCommand(config = {}, log = () => {}) {
  if (config.ytdlpPath) return pickYtdlpCommand({ configPath: config.ytdlpPath });
  if (cached) return cached;
  let standaloneOk = false;
  if (existsSync(STANDALONE)) {
    const v = versionOk(STANDALONE);
    standaloneOk = v.ok;
    if (!v.ok) {
      // Quarantine so nothing spawns it again; postinstall refetch
      // (verified) or the pip fallback below takes over.
      try { renameSync(STANDALONE, `${STANDALONE}.corrupt`); } catch {}
      log('yt-dlp standalone corrupt — quarantined',
        `» ${v.error || 'version check failed'}${isCorruptBinaryError(v.error) ? ' (zlib/PyInstaller payload)' : ''}\n» falling back to pip yt-dlp`);
    } else console.log('yt-dlp standalone OK:', v.version);
  }
  let pip = pipOk();
  if (!standaloneOk && !pip) pip = installPipYtdlp(log);
  cached = pickYtdlpCommand({ standaloneOk, pipOk: pip, bundledOk: existsSync(BUNDLED) });
  console.log('yt-dlp command:', cached.kind, cached.cmd, cached.prefix.join(' '));
  return cached;
}
export const resetYtdlpCache = () => { cached = null; };
