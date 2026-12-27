// postinstall: youtube-dl-exec ships yt-dlp as a Python zipapp (needs
// python3). If python3 is missing on the host, fetch the standalone binary
// instead. Non-fatal: install never fails because of this.
import { execFileSync } from 'node:child_process';
import { createWriteStream, existsSync, chmodSync, mkdirSync } from 'node:fs';
import { get } from 'node:https';

const bundled = 'node_modules/youtube-dl-exec/bin/yt-dlp';
const standalone = 'bin/yt-dlp-standalone';
try {
  if (existsSync(standalone)) process.exit(0);
  execFileSync(bundled, ['--version'], { stdio: 'ignore', timeout: 15_000 });
  console.log('yt-dlp zipapp OK (python3 present)');
  process.exit(0);
} catch { /* fall through to standalone download */ }

const asset = process.arch === 'arm64' ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux';
const url = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${asset}`;
console.log(`python3 missing, downloading standalone yt-dlp (${asset})…`);
mkdirSync('bin', { recursive: true });
const download = (u, redirects = 0) => new Promise((resolve, reject) => {
  get(u, { headers: { 'user-agent': 'desire-bot' } }, (res) => {
    if ([301, 302, 307, 308].includes(res.statusCode) && redirects < 5)
      return resolve(download(res.headers.location, redirects + 1));
    if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`));
    const file = createWriteStream(standalone);
    res.pipe(file);
    file.on('finish', () => file.close(resolve));
    file.on('error', reject);
  }).on('error', reject);
});
download(url)
  .then(() => { chmodSync(standalone, 0o755); console.log('standalone yt-dlp ready'); })
  .catch(e => console.warn('yt-dlp standalone download failed (music may not work):', e.message));
