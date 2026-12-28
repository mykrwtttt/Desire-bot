// postinstall: fetch the strongest no-cookie YouTube stack, VERIFIED:
//   1. standalone yt-dlp (bundles curl_cffi -> --impersonate chrome)
//   2. bgutil PO-token yt-dlp plugin zip -> bin/yt-dlp-plugins/
//   3. bgutil-pot PO-token provider server binary -> bin/bgutil-pot
//   4. Deno -> bin/deno (yt-dlp JS runtime; Node 20 on Actions is
//      below yt-dlp's Node >=22 floor, so challenges went unsolved)
// Root cause of the zlib-header crash: a truncated standalone binary
// was accepted (only ">10KB" was checked) and PyInstaller then failed
// extracting its payload. Now every file downloads to .tmp, must match
// Content-Length exactly, pass magic bytes + realistic min size,
// yt-dlp must match the release SHA2-256SUMS, executables must pass a
// --version/--help smoke run, and only then atomically rename into
// place. 3 retries each; a failed fetch keeps any existing good copy.
// If the standalone still fails, fall back to pip yt-dlp[default]
// in bin/pylibs (runtime uses python3 -m yt_dlp). Non-fatal overall.
import { createWriteStream, existsSync, chmodSync, mkdirSync, statSync,
  renameSync, unlinkSync, readFileSync, openSync, readSync, closeSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { get } from 'node:https';

const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64';
const YT_NAME = `yt-dlp_linux${arch === 'aarch64' ? '_aarch64' : ''}`;
const FILES = [
  { url: `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${YT_NAME}`,
    dest: 'bin/yt-dlp-standalone', exec: true, magic: 'elf', min: 10_000_000,
    sums: 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/SHA2-256SUMS', sumsName: YT_NAME,
    smoke: ['--version'] },
  { url: 'https://github.com/jim60105/bgutil-ytdlp-pot-provider-rs/releases/latest/download/bgutil-ytdlp-pot-provider-rs.zip',
    dest: 'bin/yt-dlp-plugins/bgutil-ytdlp-pot-provider-rs.zip', extract: true, magic: 'zip', min: 1_000 }, // real zip is ~6KB
  { url: `https://github.com/jim60105/bgutil-ytdlp-pot-provider-rs/releases/latest/download/bgutil-pot-linux-${arch}`,
    dest: 'bin/bgutil-pot', exec: true, magic: 'elf', min: 1_000_000, smoke: ['--version'] },
  { url: `https://github.com/denoland/deno/releases/latest/download/deno-${arch}-unknown-linux-gnu.zip`,
    dest: 'bin/deno.zip', extract: true, extractDir: 'bin', magic: 'zip', min: 10_000_000,
    sums: `https://github.com/denoland/deno/releases/latest/download/deno-${arch}-unknown-linux-gnu.zip.sha256sum`,
    sumsName: `deno-${arch}-unknown-linux-gnu.zip` },
];

const download = (u, dest, redirects = 0) => new Promise((resolve, reject) => {
  get(u, { headers: { 'user-agent': 'desire-bot' } }, (res) => {
    if ([301, 302, 307, 308].includes(res.statusCode) && redirects < 5)
      return resolve(download(res.headers.location, dest, redirects + 1));
    if (res.statusCode !== 200) { res.resume(); return reject(new Error(`HTTP ${res.statusCode}`)); }
    const expected = Number(res.headers['content-length'] || 0);
    const file = createWriteStream(dest);
    let got = 0;
    res.on('data', d => { got += d.length; });
    res.pipe(file);
    res.on('error', reject);
    file.on('error', reject);
    file.on('finish', () => file.close(() =>
      expected && got !== expected
        ? reject(new Error(`truncated download: ${got}/${expected} bytes`))
        : resolve(got)));
  }).on('error', reject);
});
const fetchText = (u, redirects = 0) => new Promise((resolve, reject) => {
  get(u, { headers: { 'user-agent': 'desire-bot' } }, (res) => {
    if ([301, 302, 307, 308].includes(res.statusCode) && redirects < 5)
      return resolve(fetchText(res.headers.location, redirects + 1));
    if (res.statusCode !== 200) { res.resume(); return reject(new Error(`HTTP ${res.statusCode}`)); }
    let s = ''; res.on('data', d => { s += d; });
    res.on('end', () => resolve(s)); res.on('error', reject);
  }).on('error', reject);
});
const magicOk = (path, kind) => {
  const fd = openSync(path, 'r'); const b = Buffer.alloc(4);
  readSync(fd, b, 0, 4, 0); closeSync(fd);
  return kind === 'elf' ? (b[0] === 0x7f && b[1] === 0x45 && b[2] === 0x4c && b[3] === 0x46)
    : (b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04);
};
const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

async function fetchVerified(f) {
  const tmp = `${f.dest}.tmp`;
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await download(f.url, tmp);
      const size = statSync(tmp).size;
      if (size < f.min) throw new Error(`too small: ${size} bytes (min ${f.min})`);
      if (!magicOk(tmp, f.magic)) throw new Error(`bad ${f.magic} magic bytes (corrupt download)`);
      if (f.sums) {
        const sums = await fetchText(f.sums);
        const line = sums.split('\n').find(l => l.trim().endsWith(f.sumsName));
        const want = line?.trim().split(/\s+/)[0]?.toLowerCase();
        if (!want) throw new Error(`no sha256 for ${f.sumsName} in SHA2-256SUMS`);
        const got = sha256(tmp);
        if (got !== want) throw new Error(`sha256 mismatch: got ${got.slice(0, 12)}… want ${want.slice(0, 12)}…`);
        console.log('sha256 OK', f.dest);
      }
      if (f.exec) chmodSync(tmp, 0o755);
      if (f.smoke) {
        const r = spawnSync(`./${tmp}`, f.smoke, { timeout: 30_000, encoding: 'utf8' });
        if (r.status !== 0) throw new Error(`smoke ${f.smoke.join(' ')} failed: ${(r.stderr || r.stdout || '').trim().split('\n').pop()}`);
        console.log('smoke OK', f.dest, (r.stdout || '').trim().split('\n')[0]);
      }
      renameSync(tmp, f.dest); // atomic: never a half-written binary in place
      console.log('fetched', f.dest, statSync(f.dest).size, 'bytes');
      return true;
    } catch (e) {
      lastErr = e;
      try { unlinkSync(tmp); } catch {}
      console.warn(`fetch attempt ${attempt}/3 failed: ${f.dest}: ${e.message}`);
    }
  }
  console.warn(`fetch failed (non-fatal): ${f.dest}: ${lastErr.message}` +
    (existsSync(f.dest) ? ' — keeping existing copy' : ''));
  return false;
}

mkdirSync('bin/yt-dlp-plugins', { recursive: true });
let standaloneOk = false;
for (const f of FILES) {
  const ok = await fetchVerified(f);
  if (f.dest === 'bin/yt-dlp-standalone') standaloneOk = ok || existsSync(f.dest);
  if (ok && f.extract) {
    const dir = f.extractDir || 'bin/yt-dlp-plugins';
    try { execFileSync('unzip', ['-o', '-q', f.dest, '-d', dir]); }
    catch { execFileSync('python3', ['-m', 'zipfile', '-e', f.dest, dir]); }
    if (f.dest === 'bin/deno.zip' && existsSync('bin/deno')) {
      chmodSync('bin/deno', 0o755);
      const r = spawnSync('./bin/deno', ['--version'], { timeout: 30_000, encoding: 'utf8' });
      console.log(r.status === 0 ? `smoke OK bin/deno ${(r.stdout || '').trim().split('\n')[0]}`
        : 'smoke FAILED bin/deno — yt-dlp will fall back to node runtime');
    }
  }
}
// Fallback: pip yt-dlp[default] into bin/pylibs (python3 -m yt_dlp).
if (!standaloneOk) {
  console.warn('standalone yt-dlp unavailable — pip fallback yt-dlp[default]');
  mkdirSync('bin/pylibs', { recursive: true });
  for (const extra of [[], ['--break-system-packages']]) {
    const r = spawnSync('python3',
      ['-m', 'pip', 'install', '--upgrade', ...extra, '--target', 'bin/pylibs', 'yt-dlp[default]'],
      { timeout: 180_000, encoding: 'utf8' });
    if (r.status === 0) { console.log('pip yt-dlp[default] installed to bin/pylibs'); break; }
    console.warn('pip fallback failed:', (r.stderr || '').trim().split('\n').pop());
  }
}
