// Pure query parsing for /play. YouTube only: song-name search,
// YouTube video links, and playlist links. Other sources refused.
//
// Music is paused for now (YouTube blocks the current host's IP with
// "Sign in to confirm you're not a bot"). While paused, every music
// command replies with this text and nothing tries to search or play.
// Flip MUSIC_PAUSED to false to bring music back.
export const MUSIC_PAUSED = true;
export const MUSIC_PAUSED_TEXT =
  'Working on it.\n\nMusic is paused for now. It will be back soon.';
const URL_RE = /^https?:\/\/\S+$/i;
export function youtubeId(url) {
  const m = String(url).match(/(?:youtube\.com\/(?:watch\?[^#]*v=|shorts\/|live\/|embed\/)|youtu\.be\/|music\.youtube\.com\/watch\?[^#]*v=)([\w-]{11})/i);
  return m ? m[1] : null;
}
export function playlistId(url) {
  const m = String(url).match(/[?&]list=([\w-]+)/i);
  return m ? m[1] : null;
}
export function parseQuery(input) {
  const q = (input || '').trim();
  if (!q) return { kind: 'empty' };
  if (URL_RE.test(q)) {
    if (!/(youtube\.com|youtu\.be)/i.test(q))
      return { kind: 'unsupported', source: 'youtube', target: q };
    const list = playlistId(q);
    const vid = youtubeId(q);
    if (vid) return { kind: 'url', source: 'youtube', target: vid };
    if (list) return { kind: 'playlist', source: 'youtube', target: list };
    return { kind: 'unsupported', source: 'youtube', target: q };
  }
  if (/^(sc|soundcloud)\s*:/i.test(q)) return { kind: 'unsupported', source: 'youtube', target: q };
  const yt = q.match(/^(yt|youtube)\s*:\s*(.+)$/i);
  return { kind: 'search', source: 'youtube', target: yt ? yt[2].trim() : q };
}
export function autocompleteChoices(tracks) {
  const seen = new Set(); const out = [];
  for (const t of tracks || []) {
    if (!t?.title || seen.has(t.url)) continue;
    seen.add(t.url);
    const mins = t.duration ? ` · ${Math.floor(t.duration / 60)}:${String(Math.floor(t.duration % 60)).padStart(2, '0')}` : '';
    let name = `${t.title}${mins} · YouTube`;
    if (name.length > 100) name = name.slice(0, 97) + '…';
    out.push({ name, value: t.url.slice(0, 100) });
    if (out.length >= 10) break;
  }
  return out;
}
