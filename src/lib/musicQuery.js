// Pure query parsing for /music play. YouTube only, via yt-dlp:
//   YouTube URL    -> play it (video or playlist)
//   anything else  -> YouTube search
// Non-YouTube links are rejected with a clean message (no SoundCloud).
const URL_RE = /^https?:\/\/\S+$/i;
export function parseQuery(input) {
  const q = (input || '').trim();
  if (!q) return { kind: 'empty' };
  if (URL_RE.test(q)) {
    if (/(youtube\.com|youtu\.be|music\.youtube\.com)/i.test(q))
      return { kind: 'url', source: 'youtube', target: q };
    return { kind: 'unsupported', source: 'youtube', target: q };
  }
  const m = q.match(/^(yt|youtube)\s*:\s*(.+)$/i);
  return { kind: 'search', source: 'youtube', target: m ? m[2].trim() : q };
}
// yt-dlp search prefix for a parsed query.
export function ytdlpTarget(parsed) {
  if (parsed.kind === 'url') return parsed.target;
  return `ytsearch5:${parsed.target}`;
}
// Normalise one yt-dlp JSON entry (flat playlist / search / single video).
export function trackFromEntry(entry, requestedBy) {
  if (!entry) return null;
  const url = entry.webpage_url || entry.original_url ||
    (entry.url && /^https?:/.test(entry.url) ? entry.url
      : entry.id && entry.ie_key === 'Youtube' ? `https://www.youtube.com/watch?v=${entry.id}` : null);
  if (!url || !/(youtube\.com|youtu\.be)/i.test(url)) return null;
  return {
    title: (entry.title || 'unknown track').slice(0, 200),
    url,
    duration: entry.duration || 0,
    source: 'youtube',
    thumbnail: entry.thumbnail || entry.thumbnails?.at(-1)?.url || null,
    requestedBy,
  };
}
export function tracksFromInfo(info, requestedBy, max = 50) {
  if (!info) return [];
  const entries = Array.isArray(info.entries) ? info.entries.filter(Boolean) : [info];
  return entries.map(e => trackFromEntry(e, requestedBy)).filter(Boolean).slice(0, max);
}
