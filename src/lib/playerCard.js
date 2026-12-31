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

let ready = false, template = null, questFrame = null, welcomeTemplate = null;
// Panels decode lazily on first use (da cleanup): boot does not
// hold every panel image in RAM, only the ones actually rendered.
const PANEL_B64 = () => ({ quest: QUEST_PANEL_B64, rankUp: RANKUP_PANEL_B64,
  streak: STREAK_PANEL_B64,
  leaderboard: LEADERBOARD_PANEL_B64, supporter: SUPPORTER_PANEL_B64,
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
function fit(ctx, str, maxW, size) {
  let s = size;
  ctx.font = `${s}px ${BOLD_STACK}`;
  while (ctx.measureText(str).width > maxW && s > 14) { s -= 2; ctx.font = `${s}px ${BOLD_STACK}`; }
  return s;
}
// Measured width at a size, same stack (safe-area checks).
function widthAt(ctx, str, size) {
  ctx.font = `${size}px ${BOLD_STACK}`;
  return ctx.measureText(str).width;
}

// avatar: optional Buffer of the player's profile picture.
// Rank/XP/streak on the template bars; locked goals and quests
// done in the empty space under the photo. No levels (da,
// 2026-12-31): the template still prints "LEVEL" and "GUILD:"
// labels — artwork is da's and untouched, so those boxes are
// left blank until he gives a new panel. The XP bar shows total
// XP toward the next rank threshold.
export function hunterCardPng({ username, rank = 'E', streak = 0,
  xp = 0, xpNext = 1150, pct: pctIn = null, avatar = null,
  goals = [], questsDone = 0, notStarted = false } = {}) {
  setup();
  const W = 1160, H = 544, S = W / 2320;
  const cv = createCanvas(W, H), ctx = cv.getContext('2d');
  ctx.drawImage(template, 0, 0, W, H);
  if (avatar) {
    try {
      const img = new Image(); img.src = avatar;
      const side = Math.min(img.width, img.height);
      ctx.save();
      ctx.beginPath(); ctx.arc(400 * S, 470 * S, 235 * S, 0, Math.PI * 2); ctx.clip();
      ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2,
        side, side, 165 * S, 235 * S, 470 * S, 470 * S);
      ctx.restore();
    } catch { /* silhouette stays */ }
  }
  const name = clean(username, 24);
  text(ctx, name, 862 * S, 345 * S,
    fit(ctx, name, 1240 * S, 112 * S));
  const num = (v) => Number(v || 0).toLocaleString('en-US');
  // LEVEL box stays blank: printed label, no levels anymore.
  const rankText = clean(rank, 6);
  text(ctx, rankText, 1318 * S, 522 * S,
    fit(ctx, rankText, 110 * S, 52 * S), { color: '#aae1ff' });
  text(ctx, rankText, 1438 * S, 532 * S,
    fit(ctx, rankText, 185 * S, 58 * S));
  const streakText = num(streak);
  const streakSize = fit(ctx, streakText, 150 * S, 58 * S);
  text(ctx, streakText, 1792 * S, 532 * S, streakSize);
  ctx.font = `${streakSize}px DesireBold, QuestBody, DesireSans`;
  text(ctx, 'days', (1792 + ctx.measureText(streakText).width / S + 14) * S,
    532 * S, 42 * S, { bold: false, color: '#e6f0ff' });
  const pct = pctIn !== null ? Math.max(0, Math.min(100, Math.round(pctIn)))
    : xpNext > 0 ? Math.max(0, Math.min(100, Math.round(xp / xpNext * 100))) : 0;
  const xpText = num(xp), xpNextText = `/ ${num(xpNext)}`;
  const xpSize = fit(ctx, `${xpText} ${xpNextText}`, 820 * S, 52 * S);
  text(ctx, xpText, 952 * S, 668 * S, xpSize);
  ctx.font = `${xpSize}px DesireBold, DesireDevanagariBold`;
  text(ctx, xpNextText, (952 + ctx.measureText(xpText).width / S + 18) * S,
    668 * S, Math.max(18, xpSize - 6 * S),
    { bold: false, color: '#96b4dc' });
  text(ctx, `${pct}%`, 1935 * S, 662 * S, 38 * S, { bold: false, color: '#96b4dc', glow: false });
  if (pct > 0) {
    const bw = 1080 * S * pct / 100;
    ctx.fillStyle = 'rgba(30,130,255,0.95)';
    ctx.beginPath(); ctx.roundRect(868 * S, 700 * S, bw, 48 * S, 10 * S); ctx.fill();
  }
  // Under the photo circle (empty template space), centered:
  // locked goals, then quests done.
  ctx.textAlign = 'center';
  if (notStarted) {
    // Inactive zero card (audit 78): say plainly that nothing
    // has started and give the one next step, instead of bare
    // zeros that look like a broken profile.
    text(ctx, 'Not started yet', 400 * S, 842 * S, 46 * S,
      { color: '#f5d0fe', glowColor: 'rgba(168,85,247,0.9)' });
    text(ctx, 'Run /quest to begin', 400 * S, 900 * S, 38 * S,
      { bold: false, color: '#cfe6ff', glow: false });
  } else {
    const labels = (goals || []).map(g =>
      g[0].toUpperCase() + g.slice(1));
    const goalLines = [];
    let line = 'Goals:';
    for (const label of labels.length ? labels : ['not set yet']) {
      const next = line === 'Goals:' ? `Goals: ${label}` : `${line} · ${label}`;
      if (widthAt(ctx, next, 40 * S) > 540 * S && line !== 'Goals:') {
        goalLines.push(line); line = label;
      } else line = next;
    }
    goalLines.push(line);
    goalLines.slice(0, 2).forEach((l, i) => {
      const shown = i === 1 && goalLines.length > 2 ? `${l} …` : l;
      text(ctx, shown, 400 * S, (842 + i * 52) * S,
        fit(ctx, shown, 540 * S, 40 * S),
        { bold: false, color: '#cfe6ff', glow: false });
    });
    const doneText = `${num(questsDone)} quest${questsDone === 1 ? '' : 's'} done`;
    text(ctx, doneText, 400 * S, 972 * S,
      fit(ctx, doneText, 540 * S, 44 * S),
      { color: '#f5d0fe', glowColor: 'rgba(168,85,247,0.9)' });
  }
  ctx.textAlign = 'left';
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
      color = PANEL_CREAM) => {
    let t = clean(str, 90);
    const fitted = fit(ctx, t, maxW, size);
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

// Quest panel: Quest bar = quest name + player, Task bar = short
// task clauses (full task text rides in the embed description —
// the bar cannot hold 8 full tasks legibly), Reward bar = payout.
export function questCardPng({ username, quest = '', lines = [], xp = 50,
  rank = 'E', done = false, avatar = null,
  note = '', proofNote = '', doneFlags = [] } = {}) {
  const { put, done: finish } = panelStage('quest');
  const raw = clean(quest, 400);
  const splitAt = raw.indexOf(' Proof: ');
  const allLines = (Array.isArray(lines) && lines.length
    ? lines.filter(l => String(l || '').trim())
        .map(l => clean(l, 170).replaceAll('﹒', '·'))
    : splitAt > 0 ? [raw.slice(0, splitAt)] : [raw]);
  const proofLine = allLines.find(l => /^post a proof photo/i.test(l));
  const list = allLines.filter(l => l !== proofLine).slice(0, 8);
  const title = done ? 'Quest complete'
    : `Daily quest · ${clean(username, 20)}${rank ? ` · Rank ${clean(rank, 6)}` : ''}`;
  put(title, 1140, 434, 545, 34);
  // Short clause = text before the em dash detail; tick finished.
  const short = list.map((l, i) => {
    const clause = l.split(' — ')[0].trim();
    return `${done || doneFlags[i] ? '✓' : `${i + 1}.`} ${clause}`;
  });
  if (done) {
    put(note ? clean(note, 80) : `All ${list.length} tasks done ✓`,
      1140, 532, 545, 30);
  } else {
    // Tasks don't fit the bar — the full list rides in the
    // embed above; /quest shows it again any time.
    put('Use /quest to see tasks', 1140, 532, 545, 30);
  }
  put(`+${xp} XP${proofNote && !done ? ' · no proof, no XP' : ''}`,
    1180, 628, 500, 28);
  return finish();
}

// Rank up panel: name bar, Rank [old] -> [new] boxes.
export function rankUpCardPng({ username, oldRank = '',
  rank = 'E', avatar = null } = {}) {
  const { put, done } = panelStage('rankUp');
  put(clean(username, 32), 1065, 472, 670, 44);
  put(clean(oldRank || rank, 8), 965, 595, 190, 44);
  put(clean(rank, 8), 1297, 595, 215, 44);
  return done();
}

// Streak panel: big count before the printed "days", name bar,
// Best line. doneToday has no space on the panel; the count and
// best are what da left room for.
export function streakFrameCardPng({ username, count = 0, best = 0,
  doneToday = false, avatar = null } = {}) {
  const { put, done } = panelStage('streak');
  const day = Math.max(0, Math.floor(Number(count) || 0));
  const bestDay = Math.max(day, Math.floor(Number(best) || 0));
  put(String(day), 1228, 428, 330, 96, 'right');
  put(clean(username, 32), 1090, 558, 660, 42);
  put(`${bestDay} day${bestDay === 1 ? '' : 's'}`, 1147, 690, 400, 38);
  return done();
}

// Leaderboard panel: rows 1-5 of the current page, name left,
// rank + XP right.
export function leaderboardCardPng({ rows = [] } = {}) {
  const { put, done } = panelStage('leaderboard');
  const rowsY = [333, 428, 523, 618, 710];
  rows.slice(0, 5).forEach((r, i) => {
    put(clean(r.name, 36), 790, rowsY[i], 380, 34, 'left');
    put(`Rank ${r.rank || 'E'} · ${Number(r.xp || 0).toLocaleString('en-US')} XP`,
      1440, rowsY[i], 270, 30, 'right', '#cbb98f');
  });
  if (!rows.length) put('No XP yet', 790, rowsY[0], 380, 34, 'left');
  return done();
}

// Supporter thank-you panel: name bar + "Supporter since ___".
// Panel top line reads "NEWPODEEP" in da's image — untouched.
export function supporterCardPng({ username, since = '' } = {}) {
  const { put, done } = panelStage('supporter');
  put(clean(username, 32), 1050, 527, 690, 44);
  put(clean(since || 'today', 24), 1185, 628, 430, 36);
  return done();
}

// Help panel: 5 [/] rows, main commands only. Full paginated
// help stays behind the category menu under the embed.
export const HELP_PANEL_COMMANDS = [
  'quest — today\'s quest list',
  'profile — your hunter card',
  'leaderboard — top members by XP',
  'streak — your progress streak',
  'help — all commands',
];
export function helpCardPng({ commands = HELP_PANEL_COMMANDS } = {}) {
  const { put, done } = panelStage('help');
  const rowsY = [412, 480, 547, 614, 681];
  commands.slice(0, 5).forEach((c, i) =>
    put(clean(c, 60), 815, rowsY[i], 600, 32, 'left'));
  return done();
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

// Welcome card (da template 1455x727, 2026-12-30): member pfp
// clipped in the circle, username centered in the top bar,
// member count after "Member #", @username in the bottom bar.
// Template bars are AI-drawn, so clean bars are redrawn on an
// exact grid over the placeholders and
// every detail is centered in OUR bars — alignment exact by
// construction. One font family; long/Hindi names shrink to fit.
export function welcomeCardPng(input) {
  const { username, avatar = null, memberCount = null } =
    typeof input === 'string' ? { username: input } : (input || {});
  setup();
  const W = 1455, H = 727;
  const cv = createCanvas(W, H), ctx = cv.getContext('2d');
  ctx.drawImage(welcomeTemplate, 0, 0, W, H);
  // Pfp in the placeholder circle (center 967,363, inner r46).
  let drewPfp = false;
  if (avatar) {
    try {
      const img = new Image(); img.src = avatar;
      const side = Math.min(img.width, img.height);
      ctx.save();
      ctx.beginPath(); ctx.arc(967, 363, 46, 0, Math.PI * 2); ctx.clip();
      ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2,
        side, side, 967 - 46, 363 - 46, 92, 92);
      ctx.restore();
      drewPfp = true;
    } catch { /* initial letter below */ }
  }
  ctx.textBaseline = 'middle';
  if (!drewPfp) {
    ctx.textAlign = 'center';
    text(ctx, clean(username, 2).slice(0, 1).toUpperCase(), 967, 373, 44,
      { color: '#d8b4fe', glowColor: 'rgba(147,51,234,0.9)' });
  }
  const name = clean(username, 32);
  ctx.textAlign = 'center';
  text(ctx, name, 967, 459, fit(ctx, name, 305, 30),
    { color: '#ffffff', glowColor: 'rgba(147,51,234,0.9)' });
  // Template already prints 'Member #' and '@' — only add the
  // values in the space da left, image itself untouched.
  ctx.textAlign = 'left';
  const count = memberCount > 0
    ? Number(memberCount).toLocaleString('en-US') : '—';
  ctx.textAlign = 'center';
  text(ctx, count, 1005, 517, fit(ctx, count, 190, 26),
    { color: '#ffffff', glowColor: 'rgba(147,51,234,0.9)' });
  text(ctx, name, 1005, 573, fit(ctx, name, 240, 26),
    { color: '#ffffff', glowColor: 'rgba(147,51,234,0.9)' });
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  return png(cv);
}
