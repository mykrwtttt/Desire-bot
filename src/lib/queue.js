// Pure music queue logic (no discord.js) so it is unit-testable.
// One GuildQueue per guild. Loop modes: 'off' | 'track' | 'queue'.
export class GuildQueue {
  constructor(maxSize = 100) {
    this.tracks = [];        // upcoming tracks
    this.current = null;     // playing track
    this.loop = 'off';
    this.maxSize = maxSize;
  }
  get size() { return this.tracks.length + (this.current ? 1 : 0); }
  // Returns how many were accepted (queue cap protects the 256MB host).
  add(tracks) {
    const room = Math.max(0, this.maxSize - this.size);
    const accepted = tracks.slice(0, room);
    this.tracks.push(...accepted);
    return accepted.length;
  }
  // Move to next track. Returns the track to play now, or null when done.
  next() {
    if (this.current && this.loop === 'track') return this.current;
    if (this.current && this.loop === 'queue') this.tracks.push(this.current);
    this.current = this.tracks.shift() ?? null;
    return this.current;
  }
  // Skip ignores track-loop (user explicitly wants the next song).
  skip() {
    if (this.current && this.loop === 'queue') this.tracks.push(this.current);
    this.current = this.tracks.shift() ?? null;
    return this.current;
  }
  remove(index) { // 1-based, upcoming only
    if (index < 1 || index > this.tracks.length) return null;
    return this.tracks.splice(index - 1, 1)[0];
  }
  shuffle(rand = Math.random) {
    for (let i = this.tracks.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [this.tracks[i], this.tracks[j]] = [this.tracks[j], this.tracks[i]];
    }
  }
  clear() { this.tracks = []; this.current = null; this.loop = 'off'; }
}
export function formatDuration(sec) {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return 'live';
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? h + ':' : ''}${mm}:${String(s).padStart(2, '0')}`;
}
