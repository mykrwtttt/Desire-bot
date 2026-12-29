// Shareable streak card: a 1000x525 PNG rendered in pure JS with
// node:zlib only — no canvas/native dependency, nothing to install
// on the host, and the pixel buffer is freed as soon as the PNG is
// encoded. Dark + minimal, matching the embed look (ui.js).
import { deflateSync } from 'node:zlib';

export const CARD_W = 1000;
export const CARD_H = 525;
export const SS = 2; // supersample, then box-downscale for smooth edges

const MILESTONES = [7, 14, 30, 60, 100, 180, 365];
export const nextMilestone = (count) =>
  MILESTONES.find(m => m > count) || count + 100;

// 5x7 bitmap font (uppercase). Usernames are uppercased for the
// card; anything outside this set becomes a space.
export const FONT = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.####', '#....', '#....', '#....', '#....', '#....', '.####'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  G: ['.####', '#....', '#....', '#.###', '#...#', '#...#', '.###.'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'],
  J: ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '##..#', '##..#', '#.#.#', '#..##', '#..##', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'],
  X: ['#...#', '.#.#.', '..#..', '..#..', '..#..', '.#.#.', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  0: ['.###.', '#..##', '#.#.#', '##..#', '#...#', '#...#', '.###.'],
  1: ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '#####'],
  2: ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  3: ['#####', '...#.', '..#..', '...#.', '....#', '#...#', '.###.'],
  4: ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  5: ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  6: ['..#..', '.#...', '#....', '####.', '#...#', '#...#', '.###.'],
  7: ['#####', '....#', '...#.', '..#..', '..#..', '..#..', '..#..'],
  8: ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  9: ['.###.', '#...#', '#...#', '.####', '....#', '...#.', '..#..'],
  '.': ['.....', '.....', '.....', '.....', '.....', '.##..', '.##..'],
  '/': ['....#', '....#', '...#.', '..#..', '.#...', '#....', '#....'],
  '-': ['.....', '.....', '.....', '#####', '.....', '.....', '.....'],
  "'": ['..#..', '..#..', '.#...', '.....', '.....', '.....', '.....'],
  ':': ['.....', '.##..', '.##..', '.....', '.##..', '.##..', '.....'],
  '!': ['..#..', '..#..', '..#..', '..#..', '..#..', '.....', '..#..'],
  '?': ['.###.', '#...#', '....#', '..##.', '..#..', '.....', '..#..'],
  '#': ['.#.#.', '.#.#.', '#####', '.#.#.', '#####', '.#.#.', '.#.#.'],
  '@': ['.###.', '#...#', '#.###', '#.#.#', '#.###', '#....', '.###.'],
  _: ['.....', '.....', '.....', '.....', '.....', '.....', '#####'],
  '+': ['.....', '..#..', '..#..', '#####', '..#..', '..#..', '.....'],
  w: ['.....', '.....', '#...#', '#...#', '#.#.#', '##.##', '.#.#.'],
  ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....'],
};
export const sanitizeCardName = (name) =>
  String(name || 'member').toUpperCase()
    .split('').map(ch => (FONT[ch] ? ch : ' ')).join('')
    .replace(/\s+/g, ' ').trim().slice(0, 18) || 'MEMBER';

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
export const C = {
  bg: hex('#101114'), panel: hex('#15161a'), card: hex('#1c1d22'),
  line: hex('#2b2d33'), track: hex('#26282e'), white: hex('#f2f3f5'),
  grey: hex('#9a9da6'), dim: hex('#6d7078'), orange: hex('#f59e0b'),
  amber: hex('#fbbf24'),
};

export class Canvas {
  constructor(w, h) { this.w = w; this.h = h; this.buf = new Uint8Array(w * h * 3); }
  set(x, y, [r, g, b]) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 3;
    this.buf[i] = r; this.buf[i + 1] = g; this.buf[i + 2] = b;
  }
  fill([r, g, b]) { for (let i = 0; i < this.buf.length; i += 3) { this.buf[i] = r; this.buf[i + 1] = g; this.buf[i + 2] = b; } }
  rect(x, y, w, h, color) {
    for (let yy = Math.round(y); yy < y + h; yy++)
      for (let xx = Math.round(x); xx < x + w; xx++) this.set(xx, yy, color);
  }
  // Rounded rect: fill, plus optional  (stroke drawn as a slightly
  // larger rounded rect behind the fill).
  roundRect(x, y, w, h, r, color, stroke) {
    if (stroke) this.roundRect(x - SS, y - SS, w + 2 * SS, h + 2 * SS, r + SS, stroke);
    r = Math.min(r, w / 2, h / 2);
    this.rect(x + r, y, w - 2 * r, h, color);
    this.rect(x, y + r, r, h - 2 * r, color);
    this.rect(x + w - r, y + r, r, h - 2 * r, color);
    for (const [cx, cy] of [[x + r, y + r], [x + w - r, y + r],
      [x + r, y + h - r], [x + w - r, y + h - r]]) this.circle(cx, cy, r, color);
  }
  circle(cx, cy, r, color) {
    for (let yy = Math.floor(cy - r); yy <= cy + r; yy++)
      for (let xx = Math.floor(cx - r); xx <= cx + r; xx++)
        if ((xx - cx) ** 2 + (yy - cy) ** 2 <= r * r) this.set(xx, yy, color);
  }
  polygon(points, color) {
    const ys = points.map(p => p[1]);
    for (let yy = Math.floor(Math.min(...ys)); yy <= Math.max(...ys); yy++) {
      const hits = [];
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [xi, yi] = points[i], [xj, yj] = points[j];
        if ((yi > yy) !== (yj > yy))
          hits.push(((xj - xi) * (yy - yi)) / (yj - yi) + xi);
      }
      hits.sort((a, b) => a - b);
      for (let k = 0; k + 1 < hits.length; k += 2)
        this.rect(Math.ceil(hits[k]), yy, Math.floor(hits[k + 1]) - Math.ceil(hits[k]) + 1, 1, color);
    }
  }
  text(x, y, str, scale, color, spacing = Math.round(scale * 1.2)) {
    let cx = x;
    for (const ch of String(str)) {
      const glyph = FONT[ch] || FONT[' '];
      for (let row = 0; row < 7; row++)
        for (let col = 0; col < 5; col++)
          if (glyph[row][col] === '#')
            this.rect(cx + col * scale, y + row * scale, scale, scale, color);
      cx += 5 * scale + spacing;
    }
    return cx - spacing - x; // drawn width
  }
}
export const textWidth = (str, scale, spacing = Math.round(scale * 1.2)) =>
  str.length ? str.length * (5 * scale + spacing) - spacing : 0;

function flame(cv, cx, cy, size, color) {
  const pts = [[0, -1], [0.34, -0.58], [0.62, -0.12], [0.6, 0.42],
    [0.32, 0.84], [0, 1], [-0.32, 0.84], [-0.6, 0.42], [-0.62, -0.12],
    [-0.34, -0.58]].map(([x, y]) => [cx + x * size, cy + y * size]);
  cv.polygon(pts, color);
}

// Minimal PNG encoder (8-bit RGB, filter 0, zlib deflate).
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
export function encodePng(cv) {
  // Box-downscale the supersampled buffer to CARD_W x CARD_H.
  const raw = Buffer.alloc(CARD_H * (1 + CARD_W * 3));
  for (let y = 0; y < CARD_H; y++) {
    const row = y * (1 + CARD_W * 3);
    raw[row] = 0; // filter: none
    for (let x = 0; x < CARD_W; x++) {
      for (let ch = 0; ch < 3; ch++) {
        let sum = 0;
        for (let dy = 0; dy < SS; dy++)
          for (let dx = 0; dx < SS; dx++)
            sum += cv.buf[(((y * SS + dy) * cv.w) + x * SS + dx) * 3 + ch];
        raw[row + 1 + x * 3 + ch] = Math.round(sum / (SS * SS));
      }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(CARD_W, 0); ihdr.writeUInt32BE(CARD_H, 4);
  ihdr[8] = 8; ihdr[9] = 2; // 8-bit, truecolour
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 6 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// streakCardPng({ username, count, best }) -> PNG Buffer.
// count/best are clamped to sane values; never throws on odd input.
export function streakCardPng({ username, count, best } = {}) {
  const day = Math.max(0, Math.floor(Number(count) || 0));
  const bestDay = Math.max(day, Math.floor(Number(best) || 0));
  const name = sanitizeCardName(username);
  const next = nextMilestone(day);
  const cv = new Canvas(CARD_W * SS, CARD_H * SS);
  const S = (n) => n * SS;
  cv.fill(C.bg);
  cv.roundRect(S(28), S(28), S(CARD_W - 56), S(CARD_H - 56), S(24), C.panel, C.line);

  // Header
  cv.circle(S(64), S(66), S(7), C.orange);
  cv.text(S(84), S(56), 'DESIRE', S(3), C.white, S(6));
  const sub = 'SELF IMPROVEMENT';
  cv.text(S(CARD_W - 56) - textWidth(sub, S(2), S(4)), S(59), sub, S(2), C.dim, S(4));
  cv.rect(S(56), S(96), S(CARD_W - 112), S(2), C.track);

  // Left: label, big day, name, best
  cv.text(S(56), S(126), 'PROGRESS STREAK', S(2), C.orange, S(5));
  const dayW = cv.text(S(54), S(152), 'DAY', S(13), C.white, S(8));
  cv.text(S(54) + dayW + S(30), S(152), String(day), S(13), C.white, S(8));
  cv.text(S(56), S(268), name, S(5), C.white, S(5));
  cv.text(S(56), S(322), bestDay > day ? `BEST ${bestDay} DAYS` : 'NEW BEST - KEEP GOING',
    S(3), C.grey, S(4));

  // Week dots: position inside the current 7-day cycle.
  const filled = day === 0 ? 0 : ((day - 1) % 7) + 1;
  for (let i = 0; i < 7; i++) {
    const cx = S(70 + i * 44), cy = S(392);
    if (i < filled) cv.circle(cx, cy, S(13), C.orange);
    else { cv.circle(cx, cy, S(13), C.line); cv.circle(cx, cy, S(11), C.panel); }
  }
  cv.text(S(70 + 7 * 44), S(385), 'THIS WEEK', S(2), C.dim, S(4));

  // Milestone progress bar
  const label = `${day} / ${next} DAYS TO NEXT MILESTONE`;
  cv.text(S(56), S(428), label, S(2), C.grey, S(3));
  cv.roundRect(S(56), S(452), S(CARD_W - 112), S(12), S(6), C.track);
  const pct = Math.min(1, day / next);
  if (pct > 0)
    cv.roundRect(S(56), S(452), Math.max(S(12), S((CARD_W - 112) * pct)), S(12), S(6), C.orange);

  cv.text(S(56), S(474), 'DISCORD.GG/ZUUQAH487w', S(2), C.dim, S(3));

  // Right panel: flame + keep going
  cv.roundRect(S(700), S(126), S(244), S(252), S(20), C.card, C.line);
  flame(cv, S(822), S(228), S(72), C.orange);
  flame(cv, S(822), S(252), S(38), C.amber);
  const keep = 'KEEP GOING';
  cv.text(S(822) - textWidth(keep, S(3), S(4)) / 2, S(326), keep, S(3), C.white, S(4));

  return encodePng(cv);
}
