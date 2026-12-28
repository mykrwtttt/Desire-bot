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
export const YT_CLIENTS = ['web', 'mweb', 'android_vr', 'tv_downgraded', 'web_embedded'];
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
    // No player_skip on web/mweb: skipping webpage/configs also skips
    // the innertube player request a PO token attaches to, so the
    // provider was never asked (self-test: obtained NO, cli fine).
    // fetch_pot=always is the actual fix: yt-dlp's default auto only
    // fetches when the client's policy requires it, and web/mweb
    // declare player PO tokens not-required — so the player request
    // went out tokenless and got bot-checked on datacenter IPs.
    // formats=missing_pot keeps token-gated formats in the list
    // instead of yt-dlp silently dropping them.
    const pot = opts.potUrl && ['web', 'mweb'].includes(client)
      ? ';fetch_pot=always;formats=missing_pot' : '';
    args.push('--extractor-args', `youtube:player_client=${client}${pot}`);
  }
  // HTTP server mode only. The Rust plugin also registers a CLI
  // provider; passing cli_path too made both providers compete and
  // the CLI one shadowed HTTP in verbose logs. Server mode is the
  // recommended path and the binary already runs as the server.
  if (opts.potUrl)
    args.push('--extractor-args', `youtubepot-bgutilhttp:base_url=${opts.potUrl}${opts.disableInnertube ? ';disable_innertube=1' : ''}`);
  if (opts.impersonate) args.push('--impersonate', 'chrome');
  return args;
}

// Clean, honest user-facing failure text. Raw yt-dlp stderr goes to
// #bot-logs only, never to members.
export function musicFailText(botCheck) {
  return botCheck
    ? 'YouTube blocked this server with a bot-check, and every client was tried.\n\nPlease try again in a little while, or share a different YouTube link.'
    : 'This song could not be played from YouTube.\n\nTry a different song or YouTube link.';
}
