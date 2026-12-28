// Extractor binary helpers (yt-dlp is only the SoundCloud extractor
// engine now; no YouTube source, clients, or PO-token stack).
export function musicFailText() {
  return 'This song could not be played from SoundCloud.\n\nTry a different song name, pick a suggestion while typing, or share a SoundCloud link.';
}
// --- corrupt-binary guard (zlib header root cause) ---
// A truncated/partially-replaced standalone binary dies with
// "zlib.error: incorrect header check" from its PyInstaller payload.
// Fetch verifies size+sha256+magic+--version; runtime re-checks once
// and falls back to pip yt-dlp instead of retrying a corrupt binary.
export const isElf = (b) => b?.length >= 4 && b[0] === 0x7f && b[1] === 0x45 && b[2] === 0x4c && b[3] === 0x46;
export const isZip = (b) => b?.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
export const isCorruptBinaryError = (e) =>
  /zlib|incorrect header check|pyinstaller|failed to extract|error loading python lib/i.test(String(e || ''));
// Parse a SHA2-256SUMS file ("<hash>  <name>" lines) into a Map.
export function parseShaSums(text) {
  const map = new Map();
  for (const line of String(text || '').split('\n')) {
    const m = line.trim().match(/^([a-f0-9]{64})\s+\*?(.+)$/i);
    if (m) map.set(m[2].trim(), m[1].toLowerCase());
  }
  return map;
}
// Pick how to invoke yt-dlp. standalone (verified) > pip module >
// youtube-dl-exec zipapp > PATH. Only standalone can impersonate
// (pip [default] bundles curl_cffi too, so it can as well).
export function pickYtdlpCommand({ configPath, standaloneOk, pipOk, bundledOk } = {}) {
  if (configPath) return { cmd: configPath, prefix: [], impersonate: false, kind: 'config' };
  if (standaloneOk) return { cmd: 'bin/yt-dlp-standalone', prefix: [], impersonate: true, kind: 'standalone' };
  if (pipOk) return { cmd: 'python3', prefix: ['-m', 'yt_dlp'], impersonate: true, kind: 'pip' };
  if (bundledOk) return { cmd: 'node_modules/youtube-dl-exec/bin/yt-dlp', prefix: [], impersonate: false, kind: 'bundled' };
  return { cmd: 'yt-dlp', prefix: [], impersonate: false, kind: 'path' };
}
