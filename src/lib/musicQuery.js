// Pure query parsing for /play. SoundCloud only: song-name search uses
// SoundCloud's full public catalog (scsearch = SoundCloud's own search
// API, not a small curated list); SoundCloud links/sets play directly.
// YouTube links and yt: prefixes are refused cleanly.
const URL_RE = /^https?:\/\/\S+$/i;
export function parseQuery(input) {
  const q = (input || '').trim();
  if (!q) return { kind: 'empty' };
  if (URL_RE.test(q)) {
    if (/(youtube\.com|youtu\.be|music\.youtube\.com)/i.test(q))
      return { kind: 'unsupported', source: 'soundcloud', target: q };
    if (/(soundcloud\.com|snd\.sc)/i.test(q))
      return { kind: 'url', source: 'soundcloud', target: q };
    if (/(audius\.co|bandcamp\.com|mixcloud\.com)/i.test(q))
      return { kind: 'url', source: 'soundcloud', target: q };
    return { kind: 'unsupported', source: 'soundcloud', target: q };
  }
  if (/^(yt|youtube)\s*:/i.test(q)) return { kind: 'unsupported', source: 'soundcloud', target: q };
  const sc = q.match(/^(sc|soundcloud)\s*:\s*(.+)$/i);
  return { kind: 'search', source: 'soundcloud', target: sc ? sc[2].trim() : q };
}
// yt-dlp target for a parsed query. SoundCloud search asks for 15 hits
// (broad catalog, autocomplete shows up to 10) so obscure songs surface.
export function ytdlpTarget(parsed, count = 15) {
  if (parsed.kind === 'url') return parsed.target;
  return `scsearch${count}:${parsed.target}`;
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
    (entry.url && /^https?:/.test(entry.url) ? entry.url : null);
  if (!url) return null;
  const source = /(soundcloud\.com|snd\.sc)/i.test(url) ? 'soundcloud'
    : /audius\.co/i.test(url) ? 'audius' : /bandcamp\.com/i.test(url) ? 'bandcamp'
    : /mixcloud\.com/i.test(url) ? 'mixcloud' : null;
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
    const tag = { soundcloud: 'SoundCloud', audius: 'Audius', bandcamp: 'Bandcamp', mixcloud: 'Mixcloud' }[t.source] || 'SoundCloud';
    let name = `${t.title}${mins} · ${tag}`;
    if (name.length > 100) name = name.slice(0, 97) + '…';
    const value = t.url.length <= 100 ? t.url : `sc:${t.title}`.slice(0, 100);
    out.push({ name, value });
    if (out.length >= 10) break;
  }
  return out;
}

// Audius public API track -> queue track. Free/legal catalog that widens
// search beyond SoundCloud; stream endpoint needs no key.
export function audiusTrack(t, requestedBy) {
  if (!t?.id || !t?.title) return null;
  const artist = t.user?.name || t.user?.handle || '';
  return {
    title: (artist ? `${t.title} · ${artist}` : t.title).slice(0, 200),
    url: `https://audius.co/tracks/${t.id}`,
    streamUrl: `https://api.audius.co/v1/tracks/${t.id}/stream?app_name=Desire`,
    duration: t.duration || 0, source: 'audius',
    thumbnail: t.artwork?.['480x480'] || t.artwork?.['150x150'] || null,
    requestedBy,
  };
}
export function mergeTracks(primary, extra, max = 15) {
  const seen = new Set(); const out = [];
  for (const t of [...(primary || []), ...(extra || [])]) {
    const k = (t.title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!t?.url || seen.has(t.url) || seen.has(k)) continue;
    seen.add(t.url); seen.add(k); out.push(t);
    if (out.length >= max) break;
  }
  return out;
}
