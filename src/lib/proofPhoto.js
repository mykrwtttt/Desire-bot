// Proof-photo checks beyond the exact content hash (audit 19/104).
// No vision service: what a photo SHOWS still cannot be verified
// from code. What can be checked cheaply and honestly:
//  - JPEG EXIF capture date: a photo clearly taken long before
//    today is not today's work, so it does not tick a quest task.
//    No EXIF (screenshots, PNG, stripped metadata) = unknown, and
//    unknown still counts — only a clear old date is rejected.
//  - Perceptual hash (dHash): the same photo cropped, resized or
//    recompressed keeps a near-identical hash, so re-uploads of
//    an old proof do not tick a second task. The threshold is
//    tight on purpose: a similar desk setup on a new day must
//    never be rejected as a duplicate.
// Metadata of every accepted proof is kept on the quest item so
// staff can spot-check the actual message later.
import { createCanvas, Image } from '@napi-rs/canvas';

export const PROOF_STALE_MS = 7 * 86_400_000; // clearly old, not clock drift
export const PHASH_MAX_DISTANCE = 4; // of 64 bits: near-identical only

// Minimal JPEG EXIF reader: APP1 "Exif\0\0" -> TIFF -> IFD0 and
// the Exif sub-IFD. DateTimeOriginal (0x9003) first, then
// CreateDate (0x9004), then IFD0 DateTime (0x0132). Returns ms
// since epoch (EXIF has no timezone; treated as local wall time
// and only compared at day scale, so the offset cannot flip a
// verdict) or null when there is no usable date.
export function jpegExifDate(buf) {
  try {
    if (!buf || buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8)
      return null;
    let off = 2;
    while (off + 4 <= buf.length) {
      if (buf[off] !== 0xff) return null;
      const marker = buf[off + 1];
      if (marker === 0xda || marker === 0xd9) return null; // image data / end
      const len = buf.readUInt16BE(off + 2);
      if (len < 2 || off + 2 + len > buf.length) return null;
      const seg = buf.subarray(off + 4, off + 2 + len);
      if (marker === 0xe1 && seg.subarray(0, 6).toString('latin1') === 'Exif\0\0')
        return tiffDate(seg.subarray(6));
      off += 2 + len;
    }
  } catch { /* malformed file: unknown date, never a crash */ }
  return null;
}
function tiffDate(t) {
  if (t.length < 8) return null;
  const le = t.subarray(0, 2).toString('latin1') === 'II';
  if (!le && t.subarray(0, 2).toString('latin1') !== 'MM') return null;
  const u16 = (o) => le ? t.readUInt16LE(o) : t.readUInt16BE(o);
  const u32 = (o) => le ? t.readUInt32LE(o) : t.readUInt32BE(o);
  if (u16(2) !== 42) return null;
  const ascii = (entryOff) => {
    const count = u32(entryOff + 4);
    const at = count <= 4 ? entryOff + 8 : u32(entryOff + 8);
    if (at + count > t.length || count > 64) return null;
    return t.subarray(at, at + count).toString('latin1').replace(/\0.*$/, '');
  };
  const readIfd = (ifdOff, wanted) => {
    const found = {};
    if (!ifdOff || ifdOff + 2 > t.length) return found;
    const n = Math.min(u16(ifdOff), 64);
    for (let i = 0; i < n; i++) {
      const e = ifdOff + 2 + i * 12;
      if (e + 12 > t.length) break;
      const tag = u16(e);
      if (tag === 0x8769) found.exifIfd = u32(e + 8); // Exif sub-IFD pointer
      else if (wanted.includes(tag)) found[tag] = ascii(e);
    }
    return found;
  };
  const ifd0 = readIfd(u32(4), [0x0132]);
  const exif = readIfd(ifd0.exifIfd, [0x9003, 0x9004]);
  for (const raw of [exif[0x9003], exif[0x9004], ifd0[0x0132]]) {
    const m = /^(\d{4})[:\-](\d{2})[:\-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(raw || '');
    if (!m) continue;
    const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
    if (Number.isFinite(ms) && +m[1] >= 2000) return ms;
  }
  return null;
}

// fresh / stale / unknown. A future date is a wrong camera clock,
// not cheating, so it counts as unknown rather than a rejection.
export function proofFreshness(buf, now = Date.now()) {
  const capturedAt = jpegExifDate(buf);
  if (!capturedAt || capturedAt > now + 86_400_000)
    return { status: 'unknown', capturedAt: capturedAt || null };
  return { status: now - capturedAt > PROOF_STALE_MS ? 'stale' : 'fresh',
    capturedAt };
}

// 64-bit difference hash of the decoded image, as 16 hex chars.
// Returns null when the bytes do not decode as an image.
export function perceptualHash(buf) {
  try {
    if (!buf || buf.length > 20 * 1024 * 1024) return null;
    const img = new Image(); img.src = buf;
    if (!img.width || !img.height) return null;
    const cv = createCanvas(9, 8), ctx = cv.getContext('2d');
    ctx.drawImage(img, 0, 0, 9, 8);
    const px = ctx.getImageData(0, 0, 9, 8).data;
    cv.width = 0; cv.height = 0;
    const grey = (x, y) => {
      const i = (y * 9 + x) * 4;
      return 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    };
    let bits = '';
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) bits += grey(x, y) > grey(x + 1, y) ? '1' : '0';
    return BigInt(`0b${bits}`).toString(16).padStart(16, '0');
  } catch { return null; }
}
export function phashDistance(a, b) {
  if (!a || !b) return Infinity;
  let x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`), n = 0;
  while (x) { n += Number(x & 1n); x >>= 1n; }
  return n;
}
// Near-duplicate of an earlier accepted proof? history entries
// are {h, at, msgId}. Exact re-uploads are already stopped by
// the content hash; this catches crop/resize/recompress.
export function nearDuplicateProof(history, phash) {
  if (!phash) return null;
  return (history || []).find(e => e?.h &&
    phashDistance(e.h, phash) <= PHASH_MAX_DISTANCE) || null;
}
export function rememberProofHash(rec, entry) {
  const g = rec.game ??= {};
  g.proofHashes = [...(Array.isArray(g.proofHashes) ? g.proofHashes : []),
    entry].slice(-90);
  return g.proofHashes;
}
