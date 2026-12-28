// postinstall: fetch the strongest no-cookie YouTube stack, latest builds:
//   1. standalone yt-dlp (bundles curl_cffi -> --impersonate chrome works;
//      the youtube-dl-exec zipapp does not bundle it)
//   2. bgutil PO-token yt-dlp plugin zip -> bin/yt-dlp-plugins/
//   3. bgutil-pot PO-token provider server binary -> bin/bgutil-pot
//      (spawned on 127.0.0.1:4416 by src/lib/potProvider.js)
// Direct release-download URLs (no GitHub API: runner IPs get rate-limited
// there). Every step is non-fatal: install never fails because of this,
// and the bot falls back to the client ladder alone if a piece is missing.
import { createWriteStream, existsSync, chmodSync, mkdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { get } from 'node:https';

const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64';
const FILES = [
  { url: `https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux${arch === 'aarch64' ? '_aarch64' : ''}`,
    dest: 'bin/yt-dlp-standalone', exec: true },
  { url: 'https://github.com/jim60105/bgutil-ytdlp-pot-provider-rs/releases/latest/download/bgutil-ytdlp-pot-provider-rs.zip',
    dest: 'bin/yt-dlp-plugins/bgutil-ytdlp-pot-provider-rs.zip', extract: true },
  { url: `https://github.com/jim60105/bgutil-ytdlp-pot-provider-rs/releases/latest/download/bgutil-pot-linux-${arch}`,
    dest: 'bin/bgutil-pot', exec: true },
];

const download = (u, dest, redirects = 0) => new Promise((resolve, reject) => {
  get(u, { headers: { 'user-agent': 'desire-bot' } }, (res) => {
    if ([301, 302, 307, 308].includes(res.statusCode) && redirects < 5)
      return resolve(download(res.headers.location, dest, redirects + 1));
    if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`));
    const file = createWriteStream(dest);
    res.pipe(file);
    file.on('finish', () => file.close(resolve));
    file.on('error', reject);
  }).on('error', reject);
});

mkdirSync('bin/yt-dlp-plugins', { recursive: true });
for (const f of FILES) {
  try {
    await download(f.url, f.dest);
    if (!existsSync(f.dest) || statSync(f.dest).size < 10_000) {
      await download(f.url, f.dest); // one retry: truncated/empty binary
      if (!existsSync(f.dest) || statSync(f.dest).size < 10_000)
        throw new Error(`downloaded file too small (${existsSync(f.dest) ? statSync(f.dest).size : 0} bytes)`);
    }
    if (f.exec) { chmodSync(f.dest, 0o755); console.log('chmod +x', f.dest, statSync(f.dest).size, 'bytes'); }
    if (f.extract) { // Rust plugin must be extracted (upstream zip-in-folder does not match Rust provider)
      try { execFileSync('unzip', ['-o', '-q', f.dest, '-d', 'bin/yt-dlp-plugins']); }
      catch { execFileSync('python3', ['-m', 'zipfile', '-e', f.dest, 'bin/yt-dlp-plugins']); }
    }
    console.log('fetched', f.dest);
  } catch (e) {
    console.warn(`fetch failed (non-fatal): ${f.dest}: ${e.message}` +
      (existsSync(f.dest) ? ' — keeping existing copy' : ''));
  }
}
