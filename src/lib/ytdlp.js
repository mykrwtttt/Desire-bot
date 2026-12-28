// Pure yt-dlp argument building for YouTube-only music (no cookies,
// no SoundCloud). Kept dependency-free so unit tests can pin the ladder.
//
// Strongest no-cookie setup against YouTube's datacenter-IP bot-check:
//   1. bgutil PO-token provider on localhost (spawned by potProvider.js)
//      + the bgutil yt-dlp plugin in bin/yt-dlp-plugins (postinstall).
//   2. Client ladder, rotated on bot-check/403: web and mweb are the
//      clients PO tokens are minted for, so they go first with the
//      provider up; android_vr / tv_downgraded / web_embedded often
//      need no token at all and cover the provider being down.
//   3. --js-runtimes node for signature/n-challenge solving.
//   4. --impersonate chrome when the standalone yt-dlp binary (which
//      bundles curl_cffi) is in use; never with the zipapp build.
export const YT_CLIENTS = ['mweb', 'web_safari', 'web', 'android_vr', 'tv_downgraded', 'web_embedded'];
// WebPO clients bgutil can mint for (player + GVS contexts).
export const POT_CLIENTS = ['mweb', 'web_safari', 'web'];
// Format fallback ladder for streaming: best audio first, then any
// combined format, then smallest (last resort on odd videos).
export const YT_FORMATS = ['bestaudio/best', 'best', 'worstaudio/worst'];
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

export const isBotCheck = (e) =>
  /sign in to confirm|not a bot|po token|bot-check|http error 403|403: forbidden/i
    .test(String(e || ''));
export const isImpersonateError = (e) =>
  /impersonate target .* (is )?not available|no impersonate target/i.test(String(e || ''));

// opts: { potUrl, pluginDir, impersonate } — all optional; absent values
// contribute no args, so yt-dlp still runs (weaker) if setup failed.
export function ytArgs(client, opts = {}) {
  const args = ['--js-runtimes', 'node'];
  if (opts.pluginDir) args.push('--plugin-dirs', opts.pluginDir);
  if (client) {
    // mweb first + player_skip=webpage,configs: the watch page is
    // the tokenless request YouTube bot-checks on datacenter IPs;
    // skipping it forces the innertube player request, which is
    // where the PO token attaches. fetch_pot=always because yt-dlp's
    // default auto only fetches when client policy requires it and
    // web/mweb declare player tokens not-required. formats=
    // missing_pot keeps token-gated formats. pot_trace (probe only)
    // logs token fetching so #bot-logs shows why obtained is NO.
    const pot = opts.potUrl && POT_CLIENTS.includes(client)
      ? `;player_skip=webpage,configs;fetch_pot=always;formats=missing_pot${opts.potTrace ? ';pot_trace=true' : ''}` : '';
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
