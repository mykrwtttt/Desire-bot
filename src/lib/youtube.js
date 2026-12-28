// YouTube via youtubei.js (InnerTube) — the same open-source method
// discord-player-youtubei uses, with the client ladder lavalink-devs
// youtube-source uses (ANDROID_VR first, then IOS/WEB...). No cookies,
// no account, no DRM bypass: only public videos whose audio format
// YouTube itself serves. If YouTube flags the host IP, playback fails
// cleanly and the self-test reports it.
import { Readable } from 'node:stream';
import { Innertube } from 'youtubei.js';

export const YT_CLIENTS = ['ANDROID_VR', 'IOS', 'WEB', 'ANDROID', 'TV', 'MWEB'];
let ytPromise = null;
export function innertube() {
  if (!ytPromise) ytPromise = Innertube.create().catch(e => { ytPromise = null; throw e; });
  return ytPromise;
}
const text = v => v?.text || v?.toString?.() || '';
export function trackFromVideo(v, requestedBy) {
  const id = v?.id || v?.video_id;
  if (!id) return null;
  const dur = v.duration?.seconds ?? v.duration ?? 0;
  return {
    title: (text(v.title) || 'unknown track').slice(0, 200),
    url: `https://www.youtube.com/watch?v=${id}`,
    videoId: id,
    duration: typeof dur === 'number' ? dur : 0,
    source: 'youtube',
    thumbnail: v.thumbnails?.[0]?.url || v.thumbnail?.[0]?.url ||
      `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    requestedBy,
  };
}
export async function searchYouTube(query, requestedBy, max = 15) {
  const yt = await innertube();
  const s = await yt.search(query, { type: 'video' });
  const out = [];
  for (const v of s.videos || []) {
    if (v.is_live) continue;
    const t = trackFromVideo(v, requestedBy);
    if (t) out.push(t);
    if (out.length >= max) break;
  }
  return out;
}
export async function resolveYouTube(parsed, requestedBy) {
  const yt = await innertube();
  if (parsed.kind === 'playlist') {
    const pl = await yt.getPlaylist(parsed.target);
    const out = (pl.videos || []).map(v => trackFromVideo(v, requestedBy)).filter(Boolean).slice(0, 50);
    if (!out.length) throw new Error('playlist is empty or private');
    return out;
  }
  if (parsed.kind === 'url') {
    const info = await yt.getBasicInfo(parsed.target, { client: 'ANDROID_VR' }).catch(() => null);
    const t = trackFromVideo({
      id: parsed.target,
      title: info?.basic_info?.title,
      duration: info?.basic_info?.duration,
      thumbnails: info?.basic_info?.thumbnail,
    }, requestedBy);
    return [t];
  }
  const out = await searchYouTube(parsed.target, requestedBy);
  if (!out.length) throw new Error('nothing found on YouTube');
  return out;
}
// Open an audio stream for a track, rotating InnerTube clients until
// one serves a playable format. Returns a Node Readable.
export async function openYouTubeStream(track) {
  const yt = await Innertube.create(); // fresh session: reused search session gets flagged
  let lastErr = null;
  for (const client of YT_CLIENTS) {
    try {
      const info = await yt.getBasicInfo(track.videoId, { client });
      if (info.playability_status?.status !== 'OK') {
        lastErr = new Error(info.playability_status?.reason || info.playability_status?.status || 'unavailable');
        continue;
      }
      const formats = (info.streaming_data?.adaptive_formats || [])
        .filter(f => f.has_audio && !f.has_video)
        .sort((a, b) => (b.url ? 1 : 0) - (a.url ? 1 : 0) || (b.bitrate || 0) - (a.bitrate || 0));
      const fmt = formats[0];
      let url = fmt?.url || null;
      if (!url && fmt?.decipher) { try { url = await fmt.decipher(yt.session.player); } catch {} }
      if (!url) { lastErr = new Error(`no audio format (${client}, ${formats.length} formats)`); continue; }
      // googlevideo only serves ranged chunks; stream 1MB ranges in order.
      const probe = await fetch(url, { headers: { Range: 'bytes=0-65535' } });
      if (!probe.ok || !probe.body) { lastErr = new Error(`stream HTTP ${probe.status} (${client})`); continue; }
      const total = Number(fmt.content_length) || 0;
      async function* chunks() {
        yield Buffer.from(await probe.arrayBuffer());
        let at = 65536;
        while (!total || at < total) {
          const end = total ? Math.min(at + 1048575, total - 1) : at + 1048575;
          const r = await fetch(url, { headers: { Range: `bytes=${at}-${end}` } });
          if (!r.ok) break;
          const buf = Buffer.from(await r.arrayBuffer());
          if (!buf.length) break;
          yield buf;
          at += buf.length;
          if (buf.length < end - (at - buf.length) + 1) break;
        }
      }
      return Readable.from(chunks());
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('YouTube stream unavailable');
}
export function musicFailText() {
  return 'This song could not be played from YouTube.\n\nTry a different song name, pick a suggestion while typing, or share a YouTube link.';
}
