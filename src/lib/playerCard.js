// Desire cards: da's /profile hunter card (kept, da loves it),
// his specialized panels (text only in the space he left), the
// purple-frame info card and the welcome card. Coin/shop/guild/
// stats/profile-edit cards were removed 2026-12-31 (da); their
// panel artwork files stay untouched, just unrendered.
import { createCanvas, Image, GlobalFonts } from '@napi-rs/canvas';
import { HUNTER_TEMPLATE_B64, QUEST_FRAME_B64,
  FONT_BOLD_B64, FONT_REG_B64, QUEST_FONT_DISPLAY_B64,
  QUEST_FONT_BODY_B64, FONT_DEVANAGARI_B64,
  FONT_DEVANAGARI_BOLD_B64,
  WELCOME_TEMPLATE_B64 } from './cardAssetsCore.js';
import { QUEST_PANEL_B64, RANKUP_PANEL_B64,
  STREAK_PANEL_B64 } from './cardAssetsPanels.js';
import { LEADERBOARD_PANEL_B64, SUPPORTER_PANEL_B64,
  HELP_PANEL_B64 } from './cardAssetsPanels2.js';
import { STREAK_LEADERBOARD_PANEL_B64 } from './cardAssetsPanels3.js';

let ready = false, template = null, questFrame = null, welcomeTemplate = null;
// Panels decode lazily on first use (da cleanup): boot does not
// hold every panel image in RAM, only the ones actually rendered.
const PANEL_B64 = () => ({ quest: QUEST_PANEL_B64, rankUp: RANKUP_PANEL_B64,
  streak: STREAK_PANEL_B64,
  leaderboard: LEADERBOARD_PANEL_B64,
  streakLeaderboard: STREAK_LEADERBOARD_PANEL_B64,
  supporter: SUPPORTER_PANEL_B64,
  help: HELP_PANEL_B64 });
const panelCache = new Map();
function panelImage(key) {
  if (!panelCache.has(key)) {
    const i = new Image();
    i.src = Buffer.from(PANEL_B64()[key], 'base64');
    panelCache.set(key, i);
  }
  return panelCache.get(key);
}
function setup() {
  if (ready) return;
  GlobalFonts.register(Buffer.from(FONT_BOLD_B64, 'base64'), 'DesireBold');
  GlobalFonts.register(Buffer.from(FONT_REG_B64, 'base64'), 'DesireSans');
  // Quest card fonts (da, 2026-12-30): cleaner/premium than DejaVu.
  GlobalFonts.register(Buffer.from(QUEST_FONT_DISPLAY_B64, 'base64'), 'QuestDisplay');
  GlobalFonts.register(Buffer.from(QUEST_FONT_BODY_B64, 'base64'), 'QuestBody');
  // Hindi (Devanagari) subsets so Hindi names render as Hindi,
  // not boxes (audit 139). Emoji fall back to a system colour
  // emoji font when the host has one; otherwise cardDisplayText
  // strips pictographs so they never show as tofu boxes — the
  // full name still shows in the embed text beside the card.
  GlobalFonts.register(Buffer.from(FONT_DEVANAGARI_B64, 'base64'), 'DesireDevanagari');
  GlobalFonts.register(Buffer.from(FONT_DEVANAGARI_BOLD_B64, 'base64'), 'DesireDevanagariBold');
  template = new Image();
  template.src = Buffer.from(HUNTER_TEMPLATE_B64, 'base64');
  questFrame = new Image();
  questFrame.src = Buffer.from(QUEST_FRAME_B64, 'base64');
  welcomeTemplate = new Image();
  welcomeTemplate.src = Buffer.from(WELCOME_TEMPLATE_B64, 'base64');
  ready = true;
}
// Encode then release the native canvas surface: without this
// each render retains ~6 MB until GC, which OOMs the 512 MB host
// once every command renders a card.
const png = (cv) => {
  const buf = cv.toBuffer('image/png');
  cv.width = 0; cv.height = 0;
  return buf;
};
// Pictographs the card fonts cannot draw would render as tofu
// boxes (audit 139), so they are stripped from card text only.
// ★ and ✓ stay: the card fonts have them and quest ticks need
// them. The embed text beside the card keeps the full name.
export const cardDisplayText = (v) => [...String(v ?? '')]
  .filter(ch => {
    const c = ch.codePointAt(0);
    if (c === 0x2605 || c === 0x2713) return true;
    return !(c >= 0x1f000 || c === 0xfe0f || c === 0x200d ||
      (c >= 0x2600 && c <= 0x27bf));
  }).join('').replace(/\s+/g, ' ').trim();
const clean = (v, max = 24) => {
  const t = cardDisplayText(v);
  return (t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t) || 'member';
};
// Safe-area capture: tests call beginSafeAreaCapture(safeRect),
// render a card, then endSafeAreaCapture() returns every text
// box that crossed the rect. All text paths (text(), frame and
// quest center(), direct fillText sites via recordTextBox) feed
// it, so a future layout change that pushes text over a border
// fails the test suite instead of reaching members.
let safeCapture = null;
export function beginSafeAreaCapture(safe) {
  safeCapture = { safe, boxes: [] };
}
export function endSafeAreaCapture() {
  const cap = safeCapture;
  safeCapture = null;
  if (!cap) return [];
  const { x, y, w, h } = cap.safe;
  return cap.boxes.filter(b =>
    b.left < x || b.right > x + w || b.top < y || b.bottom > y + h);
}
export function recordTextBox(ctx, str, x, y, size, align = null) {
  if (!safeCapture || !str) return;
  const w = ctx.measureText(str).width;
  const a = align || ctx.textAlign || 'left';
  const left = a === 'center' ? x - w / 2 : a === 'right' ? x - w : x;
  const middle = ctx.textBaseline === 'middle';
  safeCapture.boxes.push({ text: String(str).slice(0, 48),
    left: Math.round(left), right: Math.round(left + w),
    top: Math.round(middle ? y - size / 2 : y - size),
    bottom: Math.round(middle ? y + size * 0.6 : y + size * 0.28) });
}
function text(ctx, str, x, y, size, { bold = true, color = '#f5faff', glow = true,
  glowColor = 'rgba(60,160,255,0.9)' } = {}) {
  ctx.font = `${size}px ${bold ? 'DesireBold, DesireDevanagariBold, QuestBody, DesireSans, DesireDevanagari, Noto Color Emoji' : 'DesireSans, DesireDevanagari, QuestBody, Noto Color Emoji'}`;
  if (glow) { ctx.shadowColor = glowColor; ctx.shadowBlur = 12; }
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
  recordTextBox(ctx, str, x, y, size);
  ctx.shadowBlur = 0;
}
const BOLD_STACK = 'DesireBold, DesireDevanagariBold, QuestBody, DesireSans, DesireDevanagari, Noto Color Emoji';
function fit(ctx, str, maxW, size, minSize = 14) {
  let s = size;
  ctx.font = `${s}px ${BOLD_STACK}`;
  while (ctx.measureText(str).width > maxW && s > minSize) { s -= 2; ctx.font = `${s}px ${BOLD_STACK}`; }
  return s;
}
// Measured width at a size, same stack (safe-area checks).
function widthAt(ctx, str, size) {
  ctx.font = `${size}px ${BOLD_STACK}`;
  return ctx.measureText(str).width;
}

// Hunter card (da final 2026-12-31, 1600x800): big pfp
// circle left (center 290,350, inner r168 — grid-measured,
// da alignment fix), name bar (center 983,233), RANK box
// value (778,456), STREAK box value (1195,456), XP bar
// (x590-1376, center y660).
// No level, no guild.
export function hunterCardPng({ username, rank = 'E', streak = 0,
  xp = 0, xpNext = 1150, pct: pctIn = null, avatar = null } = {}) {
  setup();
  const W = 1600, H = 800;
  const cv = createCanvas(W, H), ctx = cv.getContext('2d');
  ctx.drawImage(template, 0, 0, W, H);
  let drewPfp = false;
  if (avatar) {
    try {
      const img = new Image(); img.src = avatar;
      const side = Math.min(img.width, img.height);
      ctx.save();
      ctx.beginPath(); ctx.arc(290, 350, 168, 0, Math.PI * 2); ctx.clip();
      ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2,
        side, side, 290 - 168, 350 - 168, 336, 336);
      ctx.restore();
      drewPfp = true;
    } catch { /* initial below */ }
  }
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  if (!drewPfp)
    text(ctx, clean(username, 2).slice(0, 1).toUpperCase(), 290, 358, 150,
      { color: '#d8b4fe', glowColor: 'rgba(147,51,234,0.9)' });
  const name = clean(username, 24);
  text(ctx, name, 983, 238, fit(ctx, name, 740, 56),
    { color: '#ffffff', glowColor: 'rgba(147,51,234,0.9)' });
  const num = (v) => Number(v || 0).toLocaleString('en-US');
  const rankText = clean(rank, 6);
  text(ctx, rankText, 778, 456, fit(ctx, rankText, 320, 84),
    { color: '#e9d5ff', glowColor: 'rgba(147,51,234,0.9)' });
  const streakText = `${num(streak)} day${Number(streak) === 1 ? '' : 's'}`;
  text(ctx, streakText, 1195, 456, fit(ctx, streakText, 330, 56),
    { color: '#e9d5ff', glowColor: 'rgba(147,51,234,0.9)' });
  const pct = pctIn !== null ? Math.max(0, Math.min(100, Math.round(pctIn)))
    : xpNext > 0 ? Math.max(0, Math.min(100, Math.round(xp / xpNext * 100))) : 0;
  if (pct > 0) {
    ctx.fillStyle = 'rgba(147,51,234,0.85)';
    ctx.beginPath();
    ctx.roundRect(592, 628, 782 * pct / 100, 64, 14); ctx.fill();
  }
  const xpText = `${num(xp)} / ${num(xpNext)} XP · ${pct}%`;
  text(ctx, xpText, 983, 664, fit(ctx, xpText, 720, 42),
    { color: '#ffffff', glowColor: 'rgba(147,51,234,0.9)' });
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  return png(cv);
}

// --- da specialized panels (2026-12-30) ---------------------------
// Panel rule: the artwork is NEVER edited — no redrawn/darkened
// bars, no covering placeholders. Only text goes into the space
// da left in each panel, centered in that space, one font family
// (DesireBold stack), shrink-to-fit, Hindi-safe. All panels are
// rendered 1600x800; coordinates below were measured on a grid
// overlay of each panel at that size.
const PANEL_CREAM = '#f3e9d2';
function panelStage(key) {
  setup();
  const templateImg = panelImage(key);
  const W = 1600, H = 800;
  const cv = createCanvas(W, H), ctx = cv.getContext('2d');
  ctx.drawImage(templateImg, 0, 0, W, H);
  ctx.textBaseline = 'middle';
  const put = (str, x, y, maxW, size, align = 'center',
      color = PANEL_CREAM, minSize = 14) => {
    let t = clean(str, 90);
    const fitted = fit(ctx, t, maxW, size, minSize);
    // Still too wide at minimum size: shorten with … so text
    // can never cross the space da left for it.
    while (t.length > 4 && widthAt(ctx, t, fitted) > maxW)
      t = t.slice(0, -2).trimEnd() + '…';
    ctx.textAlign = align;
    text(ctx, t, x, y, fitted,
      { color, glowColor: 'rgba(0,0,0,0.85)' });
    ctx.textAlign = 'left';
  };
  const done = () => { ctx.textBaseline = 'alphabetic'; return png(cv); };
  return { cv, ctx, put, done };
}

// Quest card (da final 2026-12-31): Gon panel only —
// "DAILY QUEST / Use /quest to see your quest / Finish it.
// Earn XP." No Quest/Task/Reward bars, nothing overlaid;
// task list + reward ride in the embed description.
export function questCardPng() {
  return panelStage('quest').done();
}

// Rank up card (da final 2026-12-31): Ichigo, "RANK UP!",
// wide name bar (center 1066,442), Rank [old] -> [new] boxes
// (centers 984,606 and 1318,606) — measured from the glow.
export function rankUpCardPng({ username, oldRank = '',
  rank = 'E', avatar = null } = {}) {
  const { put, done } = panelStage('rankUp');
  put(clean(username, 32), 1066, 446, 540, 58);
  put(clean(oldRank || rank, 8), 984, 610, 180, 64);
  put(clean(rank, 8), 1318, 610, 180, 64);
  return done();
}

// Streak card (da final 2026-12-31): Saitama, "STREAK",
// big count right-aligned before printed "days" (x1141,
// center y430), purple name bar (center 1095,572), best
// value after printed "Best" (ends x919, center y700).
export function streakFrameCardPng({ username, count = 0, best = 0,
  doneToday = false, avatar = null } = {}) {
  const { put, done } = panelStage('streak');
  const day = Math.max(0, Math.floor(Number(count) || 0));
  const bestDay = Math.max(day, Math.floor(Number(best) || 0));
  put(String(day), 1110, 438, 340, 110, 'right');
  put(clean(username, 32), 1095, 576, 640, 54);
  put(`${bestDay} day${bestDay === 1 ? '' : 's'}`, 945, 704, 420, 44, 'left');
  return done();
}

// Leaderboard card (da final 2026-12-31, text enlarged
// 2027-01-01 to match the streak board): Jinwoo throne,
// printed rows 1.-5. with lines. Name one uniform bold
// size (46) on every row; rank + XP right at one uniform
// size (42, shrinking for ALL rows together only when a
// huge XP count needs it). Long names end with … — text
// never overlaps or crosses the panel edge.
export function leaderboardCardPng({ rows = [] } = {}) {
  const { ctx, put, done } = panelStage('leaderboard');
  const rowsY = [348, 440, 532, 624, 716];
  const ink = '#fff8e1';
  const prepared = rows.slice(0, 5).map((r) => ({
    name: clean(r.name, 36),
    xpText: `${r.rank || 'E'} · ${Number(r.xp || 0).toLocaleString('en-US')} XP`,
  }));
  const xpSize = prepared.length
    ? Math.min(...prepared.map(r => fit(ctx, r.xpText, 400, 42, 36)))
    : 42;
  prepared.forEach((r, i) => {
    const xpX = 1460 - widthAt(ctx, r.xpText, xpSize);
    put(r.name, 785, rowsY[i],
      Math.max(200, xpX - 24 - 785), 46, 'left', ink, 46);
    put(r.xpText, 1460, rowsY[i], 400, xpSize, 'right', ink, xpSize);
  });
  if (!prepared.length)
    put('No XP yet', 785, rowsY[0], 360, 46, 'left', ink, 46);
  return done();
}

// Streak leaderboard card (da final 2027-01-01): Saitama,
// printed rows 1.-5. with lines, same family as the XP
// leaderboard. Name + days are ONE uniform bold size on
// every row (50 — da live check: mixed sizes looked off,
// the smaller size is right, not too much, not too less).
// A huge day count (3,000 / 100,000 days) shrinks the days
// size for ALL rows together, and a long name ends with …,
// so text never overlaps or crosses the panel edge.
export function streakLeaderboardCardPng({ rows = [] } = {}) {
  const { ctx, put, done } = panelStage('streakLeaderboard');
  const rowsY = [334, 424, 514, 604, 694];
  const ink = '#fff8e1';
  const SIZE = 50;
  const prepared = rows.slice(0, 5).map((r) => {
    const days = Math.max(0, Math.floor(Number(r.days) || 0));
    return { name: clean(r.name, 36),
      dayText: `${days.toLocaleString('en-US')} day${days === 1 ? '' : 's'}` };
  });
  const daySize = prepared.length
    ? Math.min(...prepared.map(r => fit(ctx, r.dayText, 400, SIZE, 40)))
    : SIZE;
  prepared.forEach((r, i) => {
    const dayX = 1470 - widthAt(ctx, r.dayText, daySize);
    put(r.name, 800, rowsY[i],
      Math.max(200, dayX - 36 - 800), SIZE, 'left', ink, SIZE);
    put(r.dayText, 1470, rowsY[i], 400, daySize, 'right', ink, daySize);
  });
  if (!prepared.length)
    put('No streaks yet', 800, rowsY[0], 520, SIZE, 'left', ink, SIZE);
  return done();
}

// Supporter card (da final 2026-12-31): Anya, "THANK YOU /
// You keep this place alive.", name bar (center 1090,574),
// date after printed "Supporter since" (ends x1125, y700).
export function supporterCardPng({ username, since = '' } = {}) {
  const { put, done } = panelStage('supporter');
  put(clean(username, 32), 1090, 578, 720, 54);
  put(clean(since || 'today', 24), 1150, 704, 300, 42, 'left');
  return done();
}

// Help card (da final 2026-12-31): Kakashi, "HELP / Stuck?
// Start here. / Use /help" — photo only, no command rows
// overlaid; the list shows in the embed description.
export function helpCardPng() {
  return panelStage('help').done();
}

// Shared purple-frame stage for the info card: same frame art,
// slice-stretched, same centered panel and fonts.
function frameStage(W, H) {
  setup();
  const cv = createCanvas(W, H), ctx = cv.getContext('2d');
  const fw = questFrame.width, fh = questFrame.height, bar = 100;
  // Glow bars shortened to the inner box (da live audit): dark
  // anime backdrop first, frame art clipped to x150..W-150 so
  // the neon bar tips never stick out past the panel sides.
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0d0221'); bg.addColorStop(1, '#05000f');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.beginPath(); ctx.rect(150, 0, W - 300, H); ctx.clip();
  ctx.drawImage(questFrame, 0, 0, fw, bar, 0, 0, W, bar * 2);
  ctx.drawImage(questFrame, 0, bar, fw, fh - bar * 2,
    0, bar * 2, W, H - bar * 4);
  ctx.drawImage(questFrame, 0, fh - bar, fw, bar, 0, H - bar * 2, W, bar * 2);
  ctx.restore();
  ctx.fillStyle = 'rgba(8,0,26,0.55)';
  ctx.beginPath(); ctx.roundRect(176, 152, W - 352, H - 224, 26); ctx.fill();
  ctx.strokeStyle = 'rgba(192,132,252,0.35)'; ctx.lineWidth = 2; ctx.stroke();
  const cx = W / 2, purple = 'rgba(168,85,247,0.95)';
  const DISPLAY = 'QuestDisplay, DesireBold, DesireDevanagariBold, Noto Color Emoji', BODY = 'QuestBody, DesireSans, DesireDevanagari, Noto Color Emoji';
  const center = (str, y, size, { font = BODY, color = '#ffffff',
    glow = false, spacing = 0 } = {}) => {
    // Safe area: shrink until the line fits x260..1340.
    while (size > 20) {
      ctx.font = `${size}px ${font}`;
      if (ctx.measureText(str).width + spacing * String(str).length <= 1080) break;
      size -= 2;
    }
    ctx.font = `${size}px ${font}`;
    try { ctx.letterSpacing = `${spacing}px`; } catch {}
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (glow) { ctx.shadowColor = purple; ctx.shadowBlur = 16; }
    ctx.fillStyle = color;
    ctx.fillText(str, cx + spacing / 2, y);
    if (safeCapture) {
      const w = ctx.measureText(str).width + spacing * String(str).length;
      safeCapture.boxes.push({ text: String(str).slice(0, 48),
        left: Math.round(cx - w / 2), right: Math.round(cx + w / 2),
        top: Math.round(y - size / 2),
        bottom: Math.round(y + size * 0.6) });
    }
    ctx.shadowBlur = 0;
    try { ctx.letterSpacing = '0px'; } catch {}
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  };
  const divider = (y) => {
    const div = ctx.createLinearGradient(cx - 110, 0, cx + 110, 0);
    div.addColorStop(0, 'rgba(192,132,252,0)');
    div.addColorStop(0.5, 'rgba(192,132,252,0.85)');
    div.addColorStop(1, 'rgba(192,132,252,0)');
    ctx.fillStyle = div; ctx.fillRect(cx - 110, y, 220, 2);
  };
  return { cv, ctx, cx, purple, DISPLAY, BODY, center, divider };
}

export const cardTextLines = (desc, max = 6) => String(desc || '')
  .split('\n')
  .map(l => l.replace(/━+/g, '').replace(/\*\*/g, '').replace(/`/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/<@[!&]?\d+>/g, '@member').replace(/<#\d+>/g, '#channel')
    .replace(/^[\s»>•·-]+/, '')
    .replace(/[\p{Extended_Pictographic}\uFE0F]/gu, '')
    .replace(/\s+/g, ' ').trim())
  .filter(Boolean).slice(0, max);
export function infoCardPng({ title = 'Desire', lines = [],
  footer = '' } = {}) {
  const W = 1600, H = 900;
  const { cv, ctx, cx, DISPLAY, BODY, center, divider } = frameStage(W, H);
  center('D E S I R E', 232, 26, { font: DISPLAY, color: '#c4b5fd' });
  const head = clean(title, 42).toUpperCase();
  let size = 56;
  ctx.font = `${size}px ${DISPLAY}`;
  while (ctx.measureText(head).width > 1080 && size > 30) {
    size -= 4; ctx.font = `${size}px ${DISPLAY}`;
  }
  center(head, 316, size, { font: DISPLAY, color: '#faf5ff', glow: true });
  divider(368);
  // Wrap lines to the panel, cap the visual rows so nothing
  // crowds the frame border.
  const rows = [];
  ctx.font = `34px ${BODY}`;
  for (const line of lines.map(l => cardTextLines(l, 1)[0]).filter(Boolean)) {
    const words = line.split(' ');
    let row = '';
    for (const w of words) {
      if (row && ctx.measureText(`${row} ${w}`).width > 1040) {
        rows.push(row); row = w;
      } else row = row ? `${row} ${w}` : w;
    }
    if (row) rows.push(row);
    if (rows.length >= 6) break;
  }
  const shown = rows.slice(0, 6);
  const y0 = 452 + Math.max(0, (6 - shown.length)) * 26;
  shown.forEach((row, i) => center(row, y0 + i * 52, 34,
    { color: i === 0 ? '#ffffff' : '#e9d5ff' }));
  if (footer) center(clean(footer, 72), 786, 25, { color: '#a78bfa' });
  return png(cv);
}

// Welcome card (da final template 1600x800, 2026-12-31):
// WELCOME TO DESIRE, ONE big profile circle, ONE name bar
// below it — no member number, no @username, no footer.
// Circle/bar measured from the artwork's purple glow:
// circle center (1066,446) inner r118; name bar spans
// x810-1322, y587-695, center (1066,641).
export function welcomeCardPng(input) {
  const { username, avatar = null } =
    typeof input === 'string' ? { username: input } : (input || {});
  setup();
  const W = 1600, H = 800;
  const cv = createCanvas(W, H), ctx = cv.getContext('2d');
  ctx.drawImage(welcomeTemplate, 0, 0, W, H);
  let drewPfp = false;
  if (avatar) {
    try {
      const img = new Image(); img.src = avatar;
      const side = Math.min(img.width, img.height);
      ctx.save();
      ctx.beginPath(); ctx.arc(1066, 446, 118, 0, Math.PI * 2); ctx.clip();
      ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2,
        side, side, 1066 - 118, 446 - 118, 236, 236);
      ctx.restore();
      drewPfp = true;
    } catch { /* initial letter below */ }
  }
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  if (!drewPfp)
    text(ctx, clean(username, 2).slice(0, 1).toUpperCase(), 1066, 456, 110,
      { color: '#d8b4fe', glowColor: 'rgba(147,51,234,0.9)' });
  const name = clean(username, 32);
  text(ctx, name, 1066, 645, fit(ctx, name, 460, 58),
    { color: '#ffffff', glowColor: 'rgba(147,51,234,0.9)' });
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  return png(cv);
}
