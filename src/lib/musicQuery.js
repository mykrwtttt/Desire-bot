// Pure query parsing for /play. YouTube is IP-blocked on some hosts, so
// plain song-name search goes to SoundCloud's full public catalog
// (scsearch = SoundCloud's own search API, not a small curated list);
// yt: prefix or a YouTube link still uses YouTube, with SoundCloud
// fallback if the stream is bot-checked. SoundCloud links play directly.
const URL_RE = /^https?:\/\/\S+$/i;
export function parseQuery(input) {
  const q = (input || '').trim();
  if (!q) return { kind: 'empty' };
  if (URL_RE.test(q)) {
    if (/(youtube\.com|youtu\.be|music\.youtube\.com)/i.test(q))
      return { kind: 'url', source: 'youtube', target: q };
    if (/(soundcloud\.com|snd\.sc)/i.test(q))
      return { kind: 'url', source: 'soundcloud', target: q };
    return { kind: 'unsupported', source: 'soundcloud', target: q };
  }
  const yt = q.match(/^(yt|youtube)\s*:\s*(.+)$/i);
  if (yt) return { kind: 'search', source: 'youtube', target: yt[2].trim() };
  const sc = q.match(/^(sc|soundcloud)\s*:\s*(.+)$/i);
  return { kind: 'search', source: 'soundcloud', target: sc ? sc[2].trim() : q };
}
// yt-dlp target for a parsed query. SoundCloud search asks for 15 hits
// (broad catalog, autocomplete shows up to 10) so obscure songs surface.
export function ytdlpTarget(parsed, count = 15) {
  if (parsed.kind === 'url') return parsed.target;
  return parsed.source === 'youtube'
    ? `ytsearch${count}:${parsed.target}`
    : `scsearch${count}:${parsed.target}`;
}
// Extra SoundCloud search variants when the exact query finds little:
// strip feat/official/bracket noise so the catalog search widens.
export function searchVariants(query) {
  const q = (query || '').trim();
  const cleaned = q.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\b(feat|ft|official|audio|video|lyrics?|hd|4k)\b\.?/gi, ' ')
    .replace(/\s+/g, ' ').trim();
  return [...new Set([q, cleaned].filter(Boolean))];
}
// Normalise one yt-dlp JSON entry (flat playlist / search / single track).
export function trackFromEntry(entry, requestedBy) {
  if (!entry) return null;
  const url = entry.webpage_url || entry.original_url ||
    (entry.url && /^https?:/.test(entry.url) ? entry.url
      : entry.id && entry.ie_key === 'Youtube' ? `https://www.youtube.com/watch?v=${entry.id}` : null);
  if (!url) return null;
  const source = /(youtube\.com|youtu\.be)/i.test(url) ? 'youtube'
    : /(soundcloud\.com|snd\.sc)/i.test(url) ? 'soundcloud' : null;
  if (!source) return null;
  return {
    title: (entry.title || 'unknown track').slice(0, 200),
    url,
    duration: entry.duration || 0,
    source,
    thumbnail: entry.thumbnail || entry.thumbnails?.at(-1)?.url || null,
    requestedBy,
  };
}
export function tracksFromInfo(info, requestedBy, max = 50) {
  if (!info) return [];
  const entries = Array.isArray(info.entries) ? info.entries.filter(Boolean) : [info];
  return entries.map(e => trackFromEntry(e, requestedBy)).filter(Boolean).slice(0, max);
}
// Discord autocomplete choices for /play: up to 10, name/value <=100 chars.
// Value is the track URL (plays exactly what was picked); very long URLs
// fall back to a sc: title search so the choice still resolves.
export function autocompleteChoices(tracks) {
  const seen = new Set(); const out = [];
  for (const t of tracks || []) {
    if (!t?.title || seen.has(t.url)) continue;
    seen.add(t.url);
    const mins = t.duration ? ` · ${Math.floor(t.duration / 60)}:${String(Math.floor(t.duration % 60)).padStart(2, '0')}` : '';
    const tag = t.source === 'youtube' ? 'YouTube' : 'SoundCloud';
    let name = `${t.title}${mins} · ${tag}`;
    if (name.length > 100) name = name.slice(0, 97) + '…';
    const value = t.url.length <= 100 ? t.url : `sc:${t.title}`.slice(0, 100);
    out.push({ name, value });
    if (out.length >= 10) break;
  }
  return out;
}
