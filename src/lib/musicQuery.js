// Pure query parsing for /music play. yt-dlp does the actual extraction:
//   URL            -> play it (YouTube / SoundCloud / playlist)
//   "sc: <words>"  -> SoundCloud search
//   anything else  -> YouTube search (or the slash `source` option)
const URL_RE = /^https?:\/\/\S+$/i;
export function parseQuery(input, sourceOption) {
  const q = (input || '').trim();
  if (!q) return { kind: 'empty' };
  if (URL_RE.test(q)) {
    const source = /soundcloud\.com/i.test(q) ? 'soundcloud'
      : /(youtube\.com|youtu\.be)/i.test(q) ? 'youtube' : 'url';
    return { kind: 'url', source, target: q };
  }
  const m = q.match(/^(sc|soundcloud|yt|youtube)\s*:\s*(.+)$/i);
  if (m) {
    const source = /^(sc|soundcloud)$/i.test(m[1]) ? 'soundcloud' : 'youtube';
    return { kind: 'search', source, target: m[2].trim() };
  }
  return { kind: 'search', source: sourceOption === 'soundcloud' ? 'soundcloud' : 'youtube', target: q };
}
// yt-dlp search prefix for a parsed query.
export function ytdlpTarget(parsed) {
  if (parsed.kind === 'url') return parsed.target;
  return `${parsed.source === 'soundcloud' ? 'scsearch5' : 'ytsearch5'}:${parsed.target}`;
}
// Normalise one yt-dlp JSON entry (flat playlist / search / single video).
export function trackFromEntry(entry, requestedBy) {
  if (!entry) return null;
  const url = entry.webpage_url || entry.original_url ||
    (entry.url && /^https?:/.test(entry.url) ? entry.url
      : entry.id && entry.ie_key === 'Youtube' ? `https://www.youtube.com/watch?v=${entry.id}` : null);
  if (!url) return null;
  return {
    title: (entry.title || 'unknown track').slice(0, 200),
    url,
    duration: entry.duration || 0,
    source: /soundcloud/i.test(url) ? 'soundcloud' : 'youtube',
    thumbnail: entry.thumbnail || entry.thumbnails?.at(-1)?.url || null,
    requestedBy,
  };
}
export function tracksFromInfo(info, requestedBy, max = 50) {
  if (!info) return [];
  const entries = Array.isArray(info.entries) ? info.entries.filter(Boolean) : [info];
  return entries.map(e => trackFromEntry(e, requestedBy)).filter(Boolean).slice(0, max);
}
