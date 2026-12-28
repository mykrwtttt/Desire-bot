// Pure yt-dlp argument building for YouTube-only music (no cookies,
// no SoundCloud). Kept dependency-free so unit tests can pin the ladder.
//
// Strongest no-cookie setup against YouTube's datacenter-IP bot-check:
//   1. bgutil PO-token provider on localhost (spawned by potProvider.js)
//      + the bgutil yt-dlp plugin in bin/yt-dlp-plugins (postinstall).
//   2. Client ladder, rotated on bot-check/403. Dec 2026 yt-dlp
//      logged-out defaults are tv_samsung + visionos (web dropped:
//      SABR-only formats, no direct URLs), so those lead; mweb /
//      web_safari follow (the WebPO clients bgutil mints GVS tokens
//      for); android_vr / tv_downgraded / web_embedded / ios_producer
//      are the no-token fallbacks. There is no tv_embedded client in
//      current yt-dlp — naming one errors the whole extraction.
//   3. A supported JS runtime for signature/n-challenge solving.
//      yt-dlp needs Deno >=2.3 or Node >=22; the Actions workflow runs
//      Node 20, which yt-dlp reports as "(unsupported)" and then cannot
//      solve challenges. postinstall therefore bundles Deno into bin/
//      and every spawn passes --js-runtimes deno:<abs path>.
//   4. --impersonate chrome when the standalone yt-dlp binary (which
//      bundles curl_cffi) is in use; never with the zipapp build.
export const YT_CLIENTS = ['visionos', 'tv_samsung', 'mweb', 'web_safari', 'android_vr', 'tv_downgraded', 'web_embedded', 'ios_producer'];
// WebPO clients bgutil can mint for (player + GVS contexts).
export const POT_CLIENTS = ['mweb', 'web_safari', 'web'];
// Format fallback ladder for streaming: direct https audio first
// (HLS/SABR-only formats pipe poorly and 403 mid-stream), then any
// audio/combined format, then smallest (last resort on odd videos).
export const YT_FORMATS = ['bestaudio[protocol^=http]/bestaudio/best', 'best[protocol^=http]/best', 'worstaudio/worst'];
// Known-stable video for the startup self-test (first YouTube video).
export const SELF_TEST_URL = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';
// Every client x format combo, client-major: exhaust formats on one
// client before rotating (format errors are per-client often).
export function attemptPlan(clients = YT_CLIENTS, formats = YT_FORMATS) {
  const plan = [];
  for (const client of clients) for (const format of formats) plan.push({ client, format });
  return plan;
}
export const POT_URL = 'http://127.0.0.1:4416';
export const PLUGIN_DIR = 'bin/yt-dlp-plugins';

// Which JS runtime yt-dlp should use. Bundled Deno wins; Node is only
// a supported runtime from v22, older Node is passed anyway as a
// best-effort fallback (no worse than no runtime).
export function jsRuntimeArg({ denoPath, nodePath } = {}) {
  if (denoPath) return `deno:${denoPath}`;
  return nodePath ? `node:${nodePath}` : 'node';
}
// Next stream attempt after a failure. A bot-check/403 is a client/IP
// verdict, not a format problem: retrying the other formats on the
// same client just burns ~18 slow spawns before the user hears
// anything. Skip straight to the next client; format errors rotate
// formats on the same client first.
export function nextAttemptIndex(plan, idx, error) {
  if (!isBotCheck(error) && !isClientDead(error)) return idx + 1;
  const client = plan[idx]?.client;
  const next = plan.findIndex((a, i) => i > idx && a.client !== client);
  return next === -1 ? plan.length : next;
}
export const isBotCheck = (e) =>
  /sign in to confirm|not a bot|po token|bot-check|http error 403|403: forbidden/i
    .test(String(e || ''));
// SABR / missing-URL / no-format verdicts are per-client too: every
// format on that client was skipped, so rotate clients, not formats.
export const isClientDead = (e) =>
  /requested format is not available|missing a url|sabr|only images are available|no video formats/i
    .test(String(e || ''));
export const isImpersonateError = (e) =>
  /impersonate target .* (is )?not available|no impersonate target/i.test(String(e || ''));

// opts: { potUrl, pluginDir, impersonate } — all optional; absent values
// contribute no args, so yt-dlp still runs (weaker) if setup failed.
export function ytArgs(client, opts = {}) {
  const args = ['--js-runtimes', opts.jsRuntime || 'node'];
  if (opts.pluginDir) args.push('--plugin-dirs', opts.pluginDir);
  if (client) {
    // player_skip=webpage only: the watch page is the tokenless
    // request YouTube bot-checks on datacenter IPs; skipping it
    // forces the innertube player request, where the PO token
    // attaches. Do NOT skip configs — Dec 2026 yt-dlp needs the
    // client config (player URL / signature timestamp) to build
    // format URLs; skipping it yields no formats at all.
    // fetch_pot=always because yt-dlp's default auto only fetches
    // when client policy requires it and web/mweb declare player
    // tokens not-required; always also mints the GVS token the
    // media URLs need. Do NOT pass formats=missing_pot: that
    // re-enables the broken tokenless formats yt-dlp skipped
    // precisely because they 403 — bestaudio then picks a dead
    // https format over a working HLS one. pot_trace (probe only)
    // logs token fetching so #bot-logs shows why obtained is NO.
    const pot = opts.potUrl && POT_CLIENTS.includes(client)
      ? `;player_skip=webpage;fetch_pot=always${opts.potTrace ? ';pot_trace=true' : ''}` : '';
    args.push('--extractor-args', `youtube:player_client=${client}${pot}`);
  }
  // HTTP server mode only. The Rust plugin also registers a CLI
  // provider; passing cli_path too made both providers compete and
  // the CLI one shadowed HTTP in verbose logs. Server mode is the
  // recommended path and the binary already runs as the server.
  // Strip trailing slash: plugin appends /get_pot itself, and
  // POT_PROVIDER_URL may arrive with one (double-slash 404s).
  if (opts.potUrl)
    args.push('--extractor-args', `youtubepot-bgutilhttp:base_url=${String(opts.potUrl).replace(/\/+$/, '')}${opts.disableInnertube ? ';disable_innertube=1' : ''}`);
  if (opts.impersonate) args.push('--impersonate', 'chrome');
  return args;
}

// Redact anything token-shaped from verbose yt-dlp output before it
// reaches #bot-logs: PO tokens, visitor data, long opaque strings.
export const redactVerbose = (text) => String(text || '')
  .replace(/(po_token|visitor_data|pot|token)(["'=:\s]+)[A-Za-z0-9_+\-/=]{16,}/gi, '$1$2<redacted>')
  .replace(/[A-Za-z0-9_-]{40,}/g, '<redacted>');
// Split the FULL verbose tail into embed-safe chunks (Discord embed
// description cap 4096; keep each chunk well under with the » prefix).
// Last `maxChunks` chunks win: the pot trace / error sits at the end.
export function verboseTailChunks(text, maxChunks = 3, size = 3200) {
  const clean = redactVerbose(text).trim();
  if (!clean) return [];
  const chunks = [];
  for (let i = 0; i < clean.length; i += size) chunks.push(clean.slice(i, i + size));
  return chunks.slice(-maxChunks);
}
export const potObtainedFrom = (verbose) =>
  /generating a (player|gvs|subs) po token|fetching (a )?(player|gvs|subs)? ?po token|po token (obtained|fetched|generated)/i.test(String(verbose || ''))
  && !/failed to (fetch|generate|obtain).*po token|no po token/i.test(String(verbose || ''));

// Clean, honest user-facing failure text. Raw yt-dlp stderr goes to
// #bot-logs only, never to members.
export function musicFailText(botCheck) {
  return botCheck
    ? 'YouTube blocked this server with a bot-check, and every client was tried.\n\nPlease try again in a little while, or share a different YouTube link.'
    : 'This song could not be played from YouTube.\n\nTry a different song or YouTube link.';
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
