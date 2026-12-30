// Solo Leveling system cards, clear words, smooth font (no pixel font).
// Hunter card: empty aesthetic template (boxes/rank places kept) with
// profile, name, level, rank, streak, XP overlaid per player.
// Quest card: da's purple neon frame, round pfp top-center with a
// rounded neon border, quest text inside the frame.
import { createCanvas, Image, GlobalFonts } from '@napi-rs/canvas';
import { HUNTER_TEMPLATE_B64, RANKUP_TEMPLATE_B64, QUEST_FRAME_B64,
  FONT_BOLD_B64, FONT_REG_B64, QUEST_FONT_DISPLAY_B64,
  QUEST_FONT_BODY_B64, FONT_DEVANAGARI_B64,
  FONT_DEVANAGARI_BOLD_B64, GUILD_INVITE_B64 } from './cardAssets.js';

let ready = false, template = null, rankUpTemplate = null, questFrame = null, guildInviteTemplate = null;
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
  rankUpTemplate = new Image();
  rankUpTemplate.src = Buffer.from(RANKUP_TEMPLATE_B64, 'base64');
  questFrame = new Image();
  questFrame.src = Buffer.from(QUEST_FRAME_B64, 'base64');
  guildInviteTemplate = new Image();
  guildInviteTemplate.src = Buffer.from(GUILD_INVITE_B64, 'base64');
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
// ★ and ✓ stay: the card fonts have them and prestige/ticks
// need them. The embed text beside the card keeps the full name.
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

const hexOf = (v) => v === undefined || v === null ? null
  : `#${(Number(v) >>> 0).toString(16).padStart(6, '0').slice(-6)}`;

// avatar: optional Buffer of the player's profile picture.
// Shop perks (da, 2026-12-30) all render here: bio line under the
// photo, title beside the name, colour = accent (name/title/bio/
// XP bar), photo replaces the avatar in the circle, ring = glowing
// ring around the circle in the chosen colour.
export function hunterCardPng({ username, level = 0, rank = 'E', streak = 0,
  xp = 0, xpNext = 500, coins = 0, guild = '', avatar = null,
  bio = '', title = '', colour = null, photo = null, ring = null,
  prestige = 0, notStarted = false } = {}) {
  setup();
  const W = 1160, H = 544, S = W / 2320;
  const cv = createCanvas(W, H), ctx = cv.getContext('2d');
  ctx.drawImage(template, 0, 0, W, H);
  const accent = hexOf(colour);
  const ringColour = hexOf(ring);
  const pic = photo || avatar;
  if (pic) {
    try {
      const img = new Image(); img.src = pic;
      const side = Math.min(img.width, img.height);
      ctx.save();
      ctx.beginPath(); ctx.arc(400 * S, 470 * S, 235 * S, 0, Math.PI * 2); ctx.clip();
      ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2,
        side, side, 165 * S, 235 * S, 470 * S, 470 * S);
      ctx.restore();
    } catch { /* silhouette stays */ }
  }
  if (ringColour) {
    ctx.save();
    ctx.shadowColor = ringColour; ctx.shadowBlur = 34 * S;
    ctx.beginPath(); ctx.arc(400 * S, 470 * S, 252 * S, 0, Math.PI * 2);
    ctx.strokeStyle = ringColour; ctx.lineWidth = 13 * S; ctx.stroke();
    ctx.restore();
    ctx.beginPath(); ctx.arc(400 * S, 470 * S, 240 * S, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 3 * S; ctx.stroke();
  }
  const name = clean(username, 24);
  let titleText = title ? clean(title, 40) : '';
  // Safe row: name left, title right, 48 units of air between.
  const nameSize = fit(ctx, name, (titleText ? 700 : 1240) * S, 112 * S);
  text(ctx, name, 862 * S, 345 * S, nameSize,
    accent ? { color: accent, glowColor: accent } : {});
  if (titleText) {
    const room = (2140 - 862 - 48) * S - widthAt(ctx, name, nameSize);
    while (titleText.length > 4 &&
        widthAt(ctx, titleText, 40 * S) > room)
      titleText = titleText.slice(0, -2).trimEnd() + '…';
    ctx.textAlign = 'right';
    text(ctx, titleText, 2140 * S, 345 * S,
      fit(ctx, titleText, Math.max(room, 120 * S), 52 * S),
      { color: accent || '#aae1ff', glowColor: accent || 'rgba(60,160,255,0.9)' });
    ctx.textAlign = 'left';
  }
  const num = (v) => Number(v || 0).toLocaleString('en-US');
  text(ctx, num(level), 1012 * S, 532 * S,
    fit(ctx, num(level), 260 * S, 58 * S));
  // Rank may be an SS prestige label (SS★2): the hexagon holds
  // the base rank only, the full label sits beside it, fitted.
  const rankText = clean(rank, 6);
  const rankBase = rankText.replace(/★.*$/, '');
  text(ctx, rankBase, 1318 * S, 522 * S,
    fit(ctx, rankBase, 110 * S, 52 * S), { color: '#aae1ff' });
  text(ctx, rankText, 1438 * S, 532 * S,
    fit(ctx, rankText, 185 * S, 58 * S));
  const streakText = num(streak);
  const streakSize = fit(ctx, streakText, 150 * S, 58 * S);
  text(ctx, streakText, 1792 * S, 532 * S, streakSize);
  ctx.font = `${streakSize}px DesireBold, QuestBody, DesireSans`;
  text(ctx, 'days', (1792 + ctx.measureText(streakText).width / S + 14) * S,
    532 * S, 42 * S, { bold: false, color: '#e6f0ff' });
  const pct = xpNext > 0 ? Math.max(0, Math.min(100, Math.round(xp / xpNext * 100))) : 0;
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
    ctx.fillStyle = accent || 'rgba(30,130,255,0.95)';
    ctx.beginPath(); ctx.roundRect(868 * S, 700 * S, bw, 48 * S, 10 * S); ctx.fill();
  }
  text(ctx, clean(guild || 'No guild yet', 24), 1115 * S, 912 * S,
    fit(ctx, clean(guild || 'No guild yet', 24), 590 * S, 48 * S));
  // Bio + coins under the photo circle (empty template space):
  // bio wrapped to two centered lines, coins below it.
  const bioText = cardDisplayText(bio).slice(0, 120);
  ctx.textAlign = 'center';
  if (bioText) {
    ctx.font = `${44 * S}px DesireSans, DesireDevanagari`;
    // Break a single huge word: it would otherwise run off
    // both sides of the card at fixed font size.
    const words = bioText.split(' ').flatMap(w =>
      w.length > 22 ? w.match(/.{1,22}/g) : [w]), lines = [];
    let line = '';
    for (const w of words) {
      if (line && ctx.measureText(`${line} ${w}`).width > 520 * S) {
        lines.push(line); line = w;
      } else line = line ? `${line} ${w}` : w;
    }
    if (line) lines.push(line);
    lines.slice(0, 2).forEach((l, i) =>
      text(ctx, i === 1 && lines.length > 2 ? `${l}…` : l,
        400 * S, (838 + i * 56) * S, 44 * S,
        { bold: false, color: accent || '#cfe6ff', glow: false }));
  } else if (notStarted) {
    // Inactive zero card (audit 78): say plainly that nothing
    // has started and give the one next step, instead of bare
    // zeros that look like a broken profile.
    text(ctx, 'Not started yet', 400 * S, 842 * S, 46 * S,
      { color: '#f5d0fe', glowColor: 'rgba(168,85,247,0.9)' });
    text(ctx, 'Run /quest in #cmds to begin', 400 * S, 900 * S, 38 * S,
      { bold: false, color: '#cfe6ff', glow: false });
  }
  const coinText = `🪙 ${num(coins)} coins` +
    (prestige > 0 ? `  ·  ★${prestige}` : '');
  text(ctx, coinText, 400 * S, 972 * S,
    fit(ctx, coinText, 540 * S, 48 * S),
    { color: '#f5d0fe', glowColor: 'rgba(168,85,247,0.9)' });
  ctx.textAlign = 'left';
  return png(cv);
}

// Rank-up card (da template, 2026-12-30): LEVEL UP template with the
// player's avatar in the circle, name + level under the heading,
// old → new rank in the RANK box, and the XP bar filled with their
// progress through the new rank (xp / xpNext within the rank span).
export function rankUpCardPng({ username, level = 0, oldRank = '', rank = 'E',
  xp = 0, xpNext = 1000, avatar = null } = {}) {
  setup();
  const W = 1600, H = 622, S = W / 2304;
  const cv = createCanvas(W, H), ctx = cv.getContext('2d');
  ctx.drawImage(rankUpTemplate, 0, 0, W, H);
  if (avatar) {
    try {
      const img = new Image(); img.src = avatar;
      ctx.save();
      ctx.beginPath(); ctx.arc(280 * S, 362 * S, 202 * S, 0, Math.PI * 2); ctx.clip();
      ctx.drawImage(img, 78 * S, 160 * S, 404 * S, 404 * S);
      ctx.restore();
    } catch { /* empty circle stays */ }
  }
  const name = clean(username, 28);
  text(ctx, name, 565 * S, 408 * S, fit(ctx, name, 1560 * S, 88 * S));
  text(ctx, `Level ${level}`, 568 * S, 472 * S, 42 * S,
    { bold: false, color: '#8fd0ff' });
  const rankText = oldRank && oldRank !== rank ? `${oldRank} → ${rank}` : clean(rank, 4);
  text(ctx, rankText, 765 * S, 588 * S, 62 * S, { color: '#aae1ff' });
  const pct = xpNext > 0 ? Math.max(0, Math.min(1, xp / xpNext)) : 1;
  if (pct > 0) {
    const grad = ctx.createLinearGradient(640 * S, 0, 2020 * S, 0);
    grad.addColorStop(0, 'rgba(20,110,255,0.95)');
    grad.addColorStop(1, 'rgba(90,200,255,0.95)');
    ctx.fillStyle = grad;
    ctx.shadowColor = 'rgba(60,160,255,0.9)'; ctx.shadowBlur = 16 * S;
    ctx.beginPath();
    // Fill the bar's full inner height; a minimum pill width keeps
    // a small progress readable instead of a blob.
    ctx.roundRect(644 * S, 678 * S, Math.max(76 * S, 1372 * S * pct), 60 * S, 16 * S);
    ctx.fill();
    ctx.shadowBlur = 0;
  }
  // Replace the template's placeholder "0 / 1000" with real numbers,
  // right-aligned inside the card so the score never runs off edge.
  const nums = (xpNext > 0
    ? `${Number(xp).toLocaleString('en-US')} / ${Number(xpNext).toLocaleString('en-US')}`
    : 'MAX');
  const numsSize = fit(ctx, nums, 300 * S, 44 * S);
  const numsW = widthAt(ctx, nums, numsSize) / S + 44;
  const cover = ctx.createLinearGradient(2028 * S, 660 * S, 2276 * S, 752 * S);
  cover.addColorStop(0, '#071c42'); cover.addColorStop(1, '#04122e');
  ctx.fillStyle = cover;
  ctx.beginPath();
  ctx.roundRect((2216 - numsW) * S, 660 * S, numsW * S, 92 * S, 12 * S);
  ctx.fill();
  ctx.textAlign = 'right';
  text(ctx, nums, 2194 * S, 724 * S, numsSize, { color: '#cfe6ff' });
  ctx.textAlign = 'left';
  return png(cv);
}

// Quest message card (da design, 2026-12-30): purple neon frame,
// the player's round pfp at top center with a rounded neon border,
// a DO THIS list of 4 real tasks, a small proof note under the
// list (never a bulleted task) and the reward pill inside the
// frame. The message itself is just the @mention
// line above this image (see modules/game.js).
// Fonts: Noto Sans Display ExtraBold (title/reward) + Noto Sans
// SemiBold (body), DejaVu fallback for non-Latin usernames.
// Alignment: every block is centered on the frame's exact center
// (x = W/2) with middle-baseline text, balanced line wrapping (no
// orphan word alone on a line) and even vertical spacing.
// avatar: optional Buffer of the player's profile picture.
// note: optional extra line (level up / new rank on completion).
export function questCardPng({ username, quest = '', lines = [], xp = 50,
  coins = 20, rank = 'E', done = false, avatar = null,
  note = '', proofNote = '', doneFlags = [] } = {}) {
  setup();
  // Purple frame, slice-stretched: top/bottom neon bars keep
  // their thickness, only the dark middle band grows. Height is
  // computed from the task list: 4 tasks = the classic 1040
  // card; 7-8 tasks (many picked goals) grow taller with a
  // compact font, so every task, the proof note and the reward
  // pill stay inside the frame with margin — never cut, and
  // never two tiny columns that turn unreadable on a phone.
  const W = 1600, cx = W / 2;
  const purple = 'rgba(168,85,247,0.95)';
  const DISPLAY = 'QuestDisplay, DesireBold, DesireDevanagariBold, Noto Color Emoji', BODY = 'QuestBody, DesireSans, DesireDevanagari, Noto Color Emoji';
  const raw = clean(quest, 400);
  const splitAt = raw.indexOf(' Proof: ');
  // ﹒ (channel prefix) renders as a wide spaced dot in the card
  // font; · sits tight against the channel name instead.
  const allLines = (Array.isArray(lines) && lines.length
    ? lines.filter(l => String(l || '').trim())
        .map(l => clean(l, 170).replaceAll('﹒', '·'))
    : splitAt > 0 ? [raw.slice(0, splitAt)] : [raw]);
  const proofLine = allLines.find(l => /^post a proof photo/i.test(l));
  const list = allLines.filter(l => l !== proofLine).slice(0, 8);
  const proofText = clean(proofNote, 120).replaceAll('﹒', '·') ||
    (proofLine ? `Note: ${proofLine[0].toLowerCase()}${proofLine.slice(1)}`
      .replace(/ for each task above$/, ' for each task') : '');
  // Balanced wrap measured on a scratch context, so the real
  // canvas can be sized before anything is drawn.
  const mctx = createCanvas(10, 10).getContext('2d');
  const wrap = (str, size, maxW, maxLines) => {
    mctx.font = `${size}px ${BODY}`;
    const at = (w) => {
      const out = []; let line = '';
      for (const word of str.split(' ')) {
        if (line && mctx.measureText(`${line} ${word}`).width > w) {
          out.push(line); line = word;
        } else line = line ? `${line} ${word}` : word;
      }
      if (line) out.push(line);
      return out;
    };
    let wrapped = at(maxW);
    if (wrapped.length > 1 && wrapped.length <= maxLines) {
      let lo = maxW / 2, hi = maxW;
      for (let i = 0; i < 12; i++) {
        const mid = (lo + hi) / 2;
        if (at(mid).length === wrapped.length) hi = mid; else lo = mid;
      }
      wrapped = at(hi);
    }
    if (wrapped.length > maxLines) {
      wrapped = wrapped.slice(0, maxLines);
      wrapped[maxLines - 1] =
        wrapped[maxLines - 1].replace(/\s+\S+$/, '') + '…';
    }
    return wrapped;
  };
  // Phone-readable minimums (audit 142): the card grows taller
  // instead of the font shrinking below 34px at 8 tasks.
  let listSize = list.length <= 4 ? 42 : list.length === 5 ? 38
    : list.length === 6 ? 36 : list.length === 7 ? 35 : 34;
  let visual = [];
  for (;;) {
    visual = list.flatMap((l, ti) => wrap(l, listSize, 1120, 3)
      .map((w, i) => ({ text: w, task: ti, first: i === 0 })));
    const fitsClassic = list.length <= 4 &&
      visual.length * (listSize + 13) <= 372;
    if (fitsClassic || (list.length > 4 &&
        visual.length <= list.length * 2 + 2) || listSize <= 30) break;
    listSize -= 2;
  }
  const lh = listSize + 12;
  const listTop = 472, listH = visual.length * lh;
  const H = Math.max(1040, listTop + listH + 330);
  const proofY = H === 1040 ? 848 : H - 298;
  const pillCenterY = H === 1040 ? 908 : H - 224;
  const listCenterY = list.length <= 4 && H === 1040 ? 650
    : listTop + listH / 2;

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
  // Soft dark panel inside the frame, exactly centered, so text
  // stays readable over the frame art; neon bars stay visible.
  ctx.fillStyle = 'rgba(8,0,26,0.55)';
  ctx.beginPath(); ctx.roundRect(176, 152, W - 352, H - 224, 26); ctx.fill();
  ctx.strokeStyle = 'rgba(192,132,252,0.35)'; ctx.lineWidth = 2; ctx.stroke();

  // Centered text with middle baseline: y is the optical center.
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
    // letterSpacing adds space after the last glyph; shift half of
    // it back so the visible text stays exactly centered.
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

  // Round pfp, exactly top-center, overlapping the top neon bar.
  const pfpY = 188, pfpR = 84;
  ctx.save();
  ctx.shadowColor = purple; ctx.shadowBlur = 34;
  ctx.beginPath(); ctx.arc(cx, pfpY, pfpR + 7, 0, Math.PI * 2);
  ctx.fillStyle = '#160733'; ctx.fill();
  ctx.restore();
  let drewAvatar = false;
  if (avatar) {
    try {
      const img = new Image(); img.src = avatar;
      // Center-crop cover, so a non-square avatar stays centered.
      const side = Math.min(img.width, img.height);
      ctx.save();
      ctx.beginPath(); ctx.arc(cx, pfpY, pfpR, 0, Math.PI * 2); ctx.clip();
      ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2,
        side, side, cx - pfpR, pfpY - pfpR, pfpR * 2, pfpR * 2);
      ctx.restore();
      drewAvatar = true;
    } catch { /* placeholder below */ }
  }
  if (!drewAvatar) {
    const grad = ctx.createLinearGradient(cx - pfpR, pfpY - pfpR, cx + pfpR, pfpY + pfpR);
    grad.addColorStop(0, '#7c3aed'); grad.addColorStop(1, '#2e1065');
    ctx.beginPath(); ctx.arc(cx, pfpY, pfpR, 0, Math.PI * 2);
    ctx.fillStyle = grad; ctx.fill();
    center(String(username || 'm').trim()[0]?.toUpperCase() || 'M', pfpY + 2, 80,
      { font: DISPLAY, color: '#f5f3ff' });
  }
  // Rounded border: bright neon ring + thin light inner ring.
  ctx.beginPath(); ctx.arc(cx, pfpY, pfpR + 4, 0, Math.PI * 2);
  ctx.strokeStyle = '#c084fc'; ctx.lineWidth = 7;
  ctx.shadowColor = purple; ctx.shadowBlur = 22; ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.beginPath(); ctx.arc(cx, pfpY, pfpR - 2, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(245,243,255,0.85)'; ctx.lineWidth = 3; ctx.stroke();

  // Title block: title, sub line (name + rank only), divider.
  center(done ? 'QUEST COMPLETE' : 'DAILY QUEST', 334, 54,
    { font: DISPLAY, color: '#faf5ff', glow: true, spacing: 6 });
  const sub = done && note ? clean(note, 90)
    : [clean(username, 20), rank ? `Rank ${clean(rank, 6)}` : '']
        .filter(Boolean).join('  ·  ');
  let subSize = 30;
  ctx.font = `${subSize}px ${BODY}`;
  while (ctx.measureText(sub).width > 1040 && subSize > 24) {
    subSize -= 2; ctx.font = `${subSize}px ${BODY}`;
  }
  center(sub, 380, subSize, { color: '#d8b4fe' });
  const div = ctx.createLinearGradient(cx - 110, 0, cx + 110, 0);
  div.addColorStop(0, 'rgba(192,132,252,0)');
  div.addColorStop(0.5, 'rgba(192,132,252,0.85)');
  div.addColorStop(1, 'rgba(192,132,252,0)');
  ctx.fillStyle = div; ctx.fillRect(cx - 110, 406, 220, 2);

  // DO THIS list: numbered tasks, finished ones ticked, block
  // left-aligned as a whole and centered in the frame, hanging
  // indent on wrapped lines. Proof is a small note under the
  // list, never a numbered task.
  center('DO THIS', 436, 27,
    { font: DISPLAY, color: '#c4b5fd', spacing: 5 });
  ctx.font = `${listSize}px ${BODY}`;
  const blockW = Math.max(...visual.map(v =>
    ctx.measureText(v.text).width)) + 56;
  const blockX = cx - blockW / 2;
  visual.forEach((v, i) => {
    const y = listCenterY + (i - (visual.length - 1) / 2) * lh;
    ctx.font = `${listSize}px ${BODY}`;
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    if (v.first) {
      const isDone = done || doneFlags[v.task];
      ctx.fillStyle = isDone ? '#4ade80' : '#c084fc';
      ctx.shadowColor = purple; ctx.shadowBlur = 10;
      ctx.fillText(isDone ? '✓' : `${v.task + 1}.`, blockX, y);
      recordTextBox(ctx, isDone ? '✓' : `${v.task + 1}.`, blockX, y, listSize);
      ctx.shadowBlur = 0;
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillText(v.text, blockX + 56, y);
    recordTextBox(ctx, v.text, blockX + 56, y, listSize);
    ctx.textBaseline = 'alphabetic';
  });

  if (proofText)
    center(proofText, proofY, 27, { color: '#c4b5fd' });

  // Reward pill inside the frame, centered, margin below.
  const reward = `+${xp} XP  ·  +${coins} coins`;
  ctx.font = `34px ${DISPLAY}`;
  const pillW = Math.ceil(ctx.measureText(reward).width) + 88;
  const pillH = 60, pillY = pillCenterY - pillH / 2;
  ctx.fillStyle = 'rgba(88,28,175,0.55)';
  ctx.beginPath(); ctx.roundRect(cx - pillW / 2, pillY, pillW, pillH, pillH / 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(216,180,254,0.8)'; ctx.lineWidth = 2; ctx.stroke();
  center(reward, pillCenterY + 1, 34,
    { font: DISPLAY, color: '#f5d0fe', glow: true });
  return png(cv);
}

// Shared purple-frame stage for the quest-options and progress
// sticky cards (da, 2026-12-30): same frame art, slice-stretched
// like the quest card, same centered panel and fonts.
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
  // Round pfp, exactly top-center, overlapping the top neon bar —
  // identical treatment to the daily quest card.
  const pfp = (username, avatar) => {
    const pfpY = 188, pfpR = 84;
    ctx.save();
    ctx.shadowColor = purple; ctx.shadowBlur = 34;
    ctx.beginPath(); ctx.arc(cx, pfpY, pfpR + 7, 0, Math.PI * 2);
    ctx.fillStyle = '#160733'; ctx.fill();
    ctx.restore();
    let drew = false;
    if (avatar) {
      try {
        const img = new Image(); img.src = avatar;
        const side = Math.min(img.width, img.height);
        ctx.save();
        ctx.beginPath(); ctx.arc(cx, pfpY, pfpR, 0, Math.PI * 2); ctx.clip();
        ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2,
          side, side, cx - pfpR, pfpY - pfpR, pfpR * 2, pfpR * 2);
        ctx.restore();
        drew = true;
      } catch { /* placeholder below */ }
    }
    if (!drew) {
      const grad = ctx.createLinearGradient(cx - pfpR, pfpY - pfpR,
        cx + pfpR, pfpY + pfpR);
      grad.addColorStop(0, '#7c3aed'); grad.addColorStop(1, '#2e1065');
      ctx.beginPath(); ctx.arc(cx, pfpY, pfpR, 0, Math.PI * 2);
      ctx.fillStyle = grad; ctx.fill();
      center(String(username || 'm').trim()[0]?.toUpperCase() || 'M', pfpY + 2, 80,
        { font: DISPLAY, color: '#f5f3ff' });
    }
    ctx.beginPath(); ctx.arc(cx, pfpY, pfpR + 4, 0, Math.PI * 2);
    ctx.strokeStyle = '#c084fc'; ctx.lineWidth = 7;
    ctx.shadowColor = purple; ctx.shadowBlur = 22; ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.beginPath(); ctx.arc(cx, pfpY, pfpR - 2, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(245,243,255,0.85)'; ctx.lineWidth = 3; ctx.stroke();
  };
  return { cv, ctx, cx, purple, DISPLAY, BODY, center, divider, pfp };
}

// Quest options card (da, 2026-12-30): every goal choice in the
// purple frame — every selected goal lit up with a tick, the
// rest muted — with the real goal buttons under the embed to
// toggle them one by one. Everything sits inside the panel with
// margin on all sides.
export function questOptionsCardPng({ username, goal = null,
  selected = null, firstTime = false, goals = [],
  rank = 'E', avatar = null } = {}) {
  const picked = new Set(selected || (goal ? [goal] : []));
  const W = 1600, H = 1040;
  const { cv, ctx, cx, purple, DISPLAY, BODY, center, divider, pfp } =
    frameStage(W, H);
  pfp(username, avatar);
  center('QUEST OPTIONS', 334, 54,
    { font: DISPLAY, color: '#faf5ff', glow: true, spacing: 6 });
  const sub = [clean(username, 20), rank ? `Rank ${clean(rank, 6)}` : '']
    .filter(Boolean).join('  ·  ');
  center(sub, 382, 30, { color: '#d8b4fe' });
  divider(414);
  const labelOf = (id) => id ? id[0].toUpperCase() + id.slice(1) : '';
  // Goal grid: 4 x 4 pills, selected filled bright, rest muted.
  // Panel spans x 176..1424, y 152..968 — the grid keeps a wide
  // margin inside it (x 236..1364, y 452..796).
  const cols = goals.length > 16 ? 5 : 4;
  const rows = Math.ceil(goals.length / cols);
  const pillW = cols === 5 ? 218 : 276;
  const pillH = rows <= 4 ? 62 : 48, gapX = 24;
  const gapY = rows <= 4 ? 18 : 12;
  const gridW = cols * pillW + (cols - 1) * gapX;
  const x0 = cx - gridW / 2, y0 = 452;
  goals.slice(0, 25).forEach((b, i) => {
    const id = typeof b === 'string' ? b : b.id;
    const label = typeof b === 'string' ? labelOf(b) : b.label;
    const x = x0 + (i % cols) * (pillW + gapX);
    const y = y0 + Math.floor(i / cols) * (pillH + gapY);
    const selected = picked.has(id);
    ctx.beginPath(); ctx.roundRect(x, y, pillW, pillH, pillH / 2);
    if (selected) {
      ctx.fillStyle = 'rgba(124,58,237,0.80)';
      ctx.shadowColor = purple; ctx.shadowBlur = 22;
      ctx.fill(); ctx.shadowBlur = 0;
      ctx.strokeStyle = '#e9d5ff'; ctx.lineWidth = 3; ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(30,10,60,0.55)'; ctx.fill();
      ctx.strokeStyle = 'rgba(192,132,252,0.35)'; ctx.lineWidth = 2;
      ctx.stroke();
    }
    const pillText = selected ? `✓ ${label}` : label;
    let pillSize = 30;
    ctx.font = `${pillSize}px ${selected ? DISPLAY : BODY}`;
    while (ctx.measureText(pillText).width > pillW - 28 && pillSize > 18) {
      pillSize -= 2;
      ctx.font = `${pillSize}px ${selected ? DISPLAY : BODY}`;
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = selected ? '#ffffff' : '#c4b5fd';
    const pillX = cx - gridW / 2 + (i % cols) * (pillW + gapX) + pillW / 2;
    ctx.fillText(pillText, pillX, y + pillH / 2 + 1);
    recordTextBox(ctx, pillText, pillX, y + pillH / 2 + 1, pillSize, 'center');
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  });
  center(firstTime
      ? 'Tap goals to pick as many as you like, then Start quest.'
      : 'Tap goals to add or remove them. This card stays open.',
    852, 28, { color: '#e9d5ff' });
center(firstTime
      ? 'Your first quest is made from the goals you pick.'
      : "Changes start from the next quest that has not started yet.",
    894, 24, { color: '#a78bfa' });
  return png(cv);
}

// Progress sticky banner (da, 2026-12-30): same purple frame,
// and it is the WHOLE sticky — one photo embed, no text embed
// under it, so the real-proof rule, the fake-proof punishment
// and the streak line all live on the card itself.



// Generic purple-frame info card (da, 2026-12-30): every old
// text-only command output gets this card in its embed — title,
// divider, clean lines inside the panel. Markdown/emoji from the
// embed text is stripped for the image; the embed keeps the full
// text so links stay clickable and text stays copyable.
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

// Streak card in the purple frame (da, 2026-12-30) — replaces
// the old dark pixel-font streak card.
export function streakFrameCardPng({ username, count = 0, best = 0,
  doneToday = false, avatar = null } = {}) {
  const W = 1600, H = 900;
  const { cv, ctx, cx, purple, DISPLAY, center, divider, pfp } =
    frameStage(W, H);
  pfp(username, avatar);
  center('PROGRESS STREAK', 336, 50,
    { font: DISPLAY, color: '#faf5ff', glow: true, spacing: 5 });
  center(clean(username, 20), 384, 30, { color: '#d8b4fe' });
  divider(416);
  const day = Math.max(0, Math.floor(Number(count) || 0));
  center(day ? `DAY ${day}` : 'NOT STARTED', 512, 92,
    { font: DISPLAY, color: '#ffffff', glow: true });
  center(day
      ? (doneToday ? 'Done for today. Keep going.'
          : 'Post a photo in progress today to keep it alive.')
      : "Post today's progress photo to make Day 1.",
    592, 32, { color: '#e9d5ff' });
  const bestDay = Math.max(day, Math.floor(Number(best) || 0));
  center(`Best streak: ${bestDay} day${bestDay === 1 ? '' : 's'}`,
    656, 32, { color: '#c4b5fd' });
  const milestones = [7, 14, 30, 60, 100, 180, 365];
  const next = milestones.find(m => m > day) || day + 100;
  const barW = 760, barX = cx - barW / 2, barY = 702;
  ctx.fillStyle = 'rgba(88,28,175,0.45)';
  ctx.beginPath(); ctx.roundRect(barX, barY, barW, 18, 9); ctx.fill();
  if (day > 0) {
    ctx.fillStyle = 'rgba(192,132,252,0.95)';
    ctx.shadowColor = purple; ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.roundRect(barX, barY, Math.max(18, barW * Math.min(1, day / next)),
      18, 9);
    ctx.fill(); ctx.shadowBlur = 0;
  }
  center(`${day} / ${next} days to the next milestone`, 756, 26,
    { color: '#a78bfa' });
  return png(cv);
}

// Welcome join card (da flow, 2026-12-30): purple frame like the
// quest cards, round pfp top-center, JOIN THE GAME, the spawned
// line, and the /quest note as a pill — everything inside the
// panel with margin. Accepts a plain name or {username, avatar}.
// Profile edit card (da flow, 2026-12-30): purple frame, pfp,
// owned perks as lit pills (nothing bought = plain message), the
// edit buttons sit under the embed. Everything inside the panel.
export function profileEditCardPng({ username, avatar = null,
  owned = [], coins = 0 } = {}) {
  const W = 1600, H = 900;
  const { cv, ctx, cx, purple, DISPLAY, BODY, center, divider, pfp } =
    frameStage(W, H);
  pfp(username, avatar);
  center('PROFILE EDIT', 356, 56,
    { font: DISPLAY, color: '#faf5ff', glow: true, spacing: 6 });
  center(clean(username, 20), 402, 30, { color: '#d8b4fe' });
  divider(430);
  if (!owned.length) {
    center('You have bought nothing you can edit yet.', 512, 38,
      { color: '#ffffff' });
    center('Buy a card perk in /coins shop, then edit it here for free.', 568, 30,
      { color: '#c4b5fd' });
    center(`Your coins: ${Number(coins).toLocaleString('en-US')}`, 646, 32,
      { font: DISPLAY, color: '#f5d0fe', glow: true });
  } else {
    center('Tap a button below to edit it. Editing is free.', 472, 30,
      { color: '#e9d5ff' });
    const cols = Math.min(owned.length, 3), pillW = 340, pillH = 66,
      gapX = 26, gapY = 22;
    const rows = Math.ceil(owned.length / cols);
    const y0 = 566 - ((rows - 1) * (pillH + gapY)) / 2;
    owned.slice(0, 6).forEach((perk, i) => {
      const inRow = Math.min(cols, owned.length - Math.floor(i / cols) * cols);
      const rowW = inRow * pillW + (inRow - 1) * gapX;
      const x = cx - rowW / 2 + (i % cols) * (pillW + gapX);
      const y = y0 + Math.floor(i / cols) * (pillH + gapY);
      ctx.beginPath(); ctx.roundRect(x, y, pillW, pillH, pillH / 2);
      ctx.fillStyle = 'rgba(124,58,237,0.80)';
      ctx.shadowColor = purple; ctx.shadowBlur = 20;
      ctx.fill(); ctx.shadowBlur = 0;
      ctx.strokeStyle = '#e9d5ff'; ctx.lineWidth = 3; ctx.stroke();
      const pillLabel = `✓ ${perk.name || perk}`;
      let pillFont = 30;
      ctx.font = `${pillFont}px ${DISPLAY}`;
      while (ctx.measureText(pillLabel).width > pillW - 32 && pillFont > 18) {
        pillFont -= 2; ctx.font = `${pillFont}px ${DISPLAY}`;
      }
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(pillLabel, x + pillW / 2, y + pillH / 2 + 1);
      recordTextBox(ctx, pillLabel, x + pillW / 2, y + pillH / 2 + 1, pillFont, 'center');
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    });
    center(`Your coins: ${Number(coins).toLocaleString('en-US')}`, 716, 30,
      { font: DISPLAY, color: '#f5d0fe', glow: true });
  }
  return png(cv);
}

// Coins balance card: same purple frame.
export function coinsCardPng({ username, coins = 0, avatar = null } = {}) {
  const W = 1600, H = 900;
  const { cv, ctx, cx, DISPLAY, center, divider, pfp } = frameStage(W, H);
  pfp(username, avatar);
  center('YOUR COINS', 356, 56,
    { font: DISPLAY, color: '#faf5ff', glow: true, spacing: 6 });
  center(clean(username, 20), 402, 30, { color: '#d8b4fe' });
  divider(430);
  center(`🪙 ${Number(coins).toLocaleString('en-US')} coins`, 512, 64,
    { font: DISPLAY, color: '#f5d0fe', glow: true });
  center('Earn: quest tasks + completion bonus · bump +10 · vote +15', 592, 30,
    { color: '#ffffff' });
  center('Spend in /coins shop on card perks and prestige stars.', 646, 30,
    { color: '#c4b5fd' });
  return png(cv);
}

// Shop card: purple frame, one row per perk on this page, price
// or OWNED on the right. Purchase/edit buttons sit under it.
export function shopFrameCardPng({ coins = 0, items = [], owned = [] } = {}) {
  const W = 1600, H = 1040;
  const { cv, ctx, cx, purple, DISPLAY, BODY, center, divider } =
    frameStage(W, H);
  center('COIN SHOP', 268, 60,
    { font: DISPLAY, color: '#faf5ff', glow: true, spacing: 6 });
  center(`Your coins: ${Number(coins).toLocaleString('en-US')}`, 322, 32,
    { font: DISPLAY, color: '#f5d0fe', glow: true });
  divider(356);
  items.slice(0, 3).forEach((item, i) => {
    const y = 396 + i * 168, x = 268, w = W - 536, h = 140;
    const isOwned = owned.includes(item.id);
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 24);
    ctx.fillStyle = isOwned ? 'rgba(88,28,175,0.45)' : 'rgba(30,10,60,0.55)';
    ctx.fill();
    ctx.strokeStyle = isOwned ? 'rgba(233,213,255,0.8)'
      : 'rgba(192,132,252,0.35)';
    ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.arc(x + 78, y + h / 2, 44, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(124,58,237,0.75)';
    ctx.shadowColor = purple; ctx.shadowBlur = 16; ctx.fill();
    ctx.shadowBlur = 0;
    ctx.font = `40px ${DISPLAY}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(item.icon || '★', x + 78, y + h / 2 + 2);
    recordTextBox(ctx, item.icon || '★', x + 78, y + h / 2 + 2, 40, 'center');
    ctx.textAlign = 'left';
    const priceText = isOwned ? 'OWNED ✓'
      : `${Number(item.price).toLocaleString('en-US')} coins`;
    ctx.font = `34px ${DISPLAY}`;
    const priceW = ctx.measureText(priceText).width;
    const textRoom = w - 152 - priceW - 72;
    let nameSize = 38;
    ctx.font = `${nameSize}px ${DISPLAY}`;
    while (ctx.measureText(clean(item.name, 30)).width > textRoom &&
        nameSize > 22) {
      nameSize -= 2; ctx.font = `${nameSize}px ${DISPLAY}`;
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillText(clean(item.name, 30), x + 152, y + 50);
    recordTextBox(ctx, clean(item.name, 30), x + 152, y + 50, nameSize);
    let useSize = 28;
    ctx.font = `${useSize}px ${BODY}`;
    while (ctx.measureText(clean(item.use, 62)).width > textRoom &&
        useSize > 18) {
      useSize -= 2; ctx.font = `${useSize}px ${BODY}`;
    }
    ctx.fillStyle = '#c4b5fd';
    ctx.fillText(clean(item.use, 62), x + 152, y + 98);
    recordTextBox(ctx, clean(item.use, 62), x + 152, y + 98, useSize);
    ctx.textAlign = 'right';
    ctx.font = `34px ${DISPLAY}`;
    ctx.fillStyle = isOwned ? '#f5d0fe' : '#e9d5ff';
    ctx.fillText(priceText, x + w - 40, y + h / 2 + 1);
    recordTextBox(ctx, priceText, x + w - 40, y + h / 2 + 1, 34, 'right');
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  });
  center('Bought once, editing is free in /profile edit.', 920, 27,
    { color: '#a78bfa' });
  return png(cv);
}

export function welcomeCardPng(input) {
  const { username, avatar = null, rank = 'E', returning = false } =
    typeof input === 'string' ? { username: input } : (input || {});
  const W = 1600, H = 900;
  const { cv, ctx, cx, DISPLAY, center, divider, pfp } = frameStage(W, H);
  pfp(username, avatar);
  center(returning ? 'WELCOME BACK' : 'JOIN THE GAME', 356, 64,
    { font: DISPLAY, color: '#faf5ff', glow: true, spacing: 6 });
  divider(404);
  const hey = returning
    ? `Hey ${clean(username, 20)}, your progress is still here`
    : `Hey ${clean(username, 20)}, you have spawned into the game`;
  let size = 40;
  ctx.font = `${size}px QuestBody, DesireSans, DesireDevanagari`;
  while (ctx.measureText(hey).width > 1080 && size > 26) {
    size -= 2; ctx.font = `${size}px QuestBody, DesireSans, DesireDevanagari`;
  }
  center(hey, 468, size, { color: '#ffffff' });
  center(returning
    ? `You are a Player. Rank ${clean(rank, 4)}. One quest every day.`
    : 'You are now a Player. Rank E. One quest every day.', 528, 32,
    { color: '#d8b4fe' });
  const pill = returning ? 'Run /quest in #cmds for today\'s quest'
    : 'Run /quest in #cmds to pick your goal';
  ctx.font = `34px ${DISPLAY}`;
  const pillW = Math.ceil(ctx.measureText(pill).width) + 88, pillH = 62;
  ctx.fillStyle = 'rgba(88,28,175,0.55)';
  ctx.beginPath();
  ctx.roundRect(cx - pillW / 2, 640 - pillH / 2, pillW, pillH, pillH / 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(216,180,254,0.8)'; ctx.lineWidth = 2; ctx.stroke();
  center(pill, 641, 34, { font: DISPLAY, color: '#f5d0fe', glow: true });
  return png(cv);
}

// Shop / guild cards: same high-quality system template as hunter card.
function systemCard({ kicker, title, lines = [], footer = '' }) {
  setup();
  const W = 1160, H = 544;
  const cv = createCanvas(W, H), ctx = cv.getContext('2d');
  ctx.drawImage(template, 0, 0, W, H);
  ctx.fillStyle = 'rgba(3,8,24,0.97)';
  ctx.beginPath(); ctx.roundRect(300, 50, 820, 444, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(96,200,255,0.8)'; ctx.lineWidth = 2; ctx.stroke();
  text(ctx, kicker, 345, 112, 24, { color: '#96c8f0' });
  text(ctx, clean(title, 30), 345, 172, fit(ctx, clean(title, 30), 730, 52));
  lines.slice(0, 6).forEach((l, i) =>
    text(ctx, clean(l, 64), 345, 235 + i * 42,
      fit(ctx, clean(l, 64), 720, 30), { bold: false, glow: false }));
  if (footer) text(ctx, clean(footer, 64), 345, 478,
    fit(ctx, clean(footer, 64), 720, 28), { color: '#8fd0ff' });
  return png(cv);
}
export const shopCardPng = ({ coins = 0, items = [] } = {}) => systemCard({
  kicker: 'NOTIFICATION', title: 'COIN SHOP',
  lines: items.map(p => `${p.name}  —  ${p.price} coins`),
  footer: `Your coins: ${coins}`,
});
export const guildCardPng = ({ name = 'Guild', members = 0, xp = 0, leader = '' } = {}) => systemCard({
  kicker: 'NOTIFICATION', title: clean(name, 30),
  lines: [`Members: ${members}`, `Guild XP: ${xp}`, leader ? `Leader: ${clean(leader, 24)}` : 'Level up together.'],
  footer: 'Desire',
});

// Fixed top image + page image below it (da design): same template,
// arrow buttons swap only the page image. Rows: circle icon, title,
// sub line, value on the right (XP place = price in shop).
export function headerCardPng(title, sub = '') {
  setup();
  const W = 1160, H = 300;
  const cv = createCanvas(W, H), ctx = cv.getContext('2d');
  // V2: full opaque background, template only as a faint texture so
  // no ghost text (HUNTER CARD / LEVEL / RANK) shows through.
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, '#04102e'); grad.addColorStop(1, '#02061a');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = 0.14; ctx.drawImage(template, 0, -120, W, 544);
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(3,10,32,0.92)';
  ctx.beginPath(); ctx.roundRect(60, 40, 1040, 220, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(96,200,255,0.9)'; ctx.lineWidth = 2; ctx.stroke();
  text(ctx, 'NOTIFICATION', 110, 108, 24, { color: '#96c8f0' });
  const t = clean(title, 30).toUpperCase();
  text(ctx, t, 110, 185, fit(ctx, t, 940, 64));
  if (sub) text(ctx, clean(sub, 70), 110, 232,
    fit(ctx, clean(sub, 70), 940, 28), { bold: false, color: '#cfe6ff', glow: false });
  return png(cv);
}
export function pageCardPng({ rows = [], footer = '' } = {}) {
  setup();
  const W = 1160, H = 544;
  const cv = createCanvas(W, H), ctx = cv.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, '#04102e'); grad.addColorStop(1, '#02061a');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = 0.14; ctx.drawImage(template, 0, 0, W, H);
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(3,10,32,0.92)';
  ctx.beginPath(); ctx.roundRect(60, 36, 1040, 472, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(96,200,255,0.85)'; ctx.lineWidth = 2; ctx.stroke();
  const medal = { 1: '#f5c542', 2: '#cfd8e3', 3: '#e08a4c' };
  rows.slice(0, 3).forEach((r, i) => {
    const y = 66 + i * 128;
    // Each row is its own card, no empty gaps.
    ctx.fillStyle = 'rgba(10,32,80,0.75)';
    ctx.beginPath(); ctx.roundRect(92, y, 976, 112, 14); ctx.fill();
    ctx.strokeStyle = 'rgba(96,180,255,0.35)'; ctx.lineWidth = 1; ctx.stroke();
    const icon = clean(r.icon || '★', 3);
    const ring = medal[icon] || 'rgba(140,220,255,0.95)';
    ctx.beginPath(); ctx.arc(175, y + 56, 44, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(20,70,160,0.9)'; ctx.fill();
    ctx.strokeStyle = ring; ctx.lineWidth = 3; ctx.stroke();
    ctx.textAlign = 'center';
    text(ctx, icon, 175, y + 70, icon.length > 1 ? 30 : 40,
      medal[icon] ? { color: medal[icon] } : {});
    ctx.textAlign = 'left';
    // Title room = row width minus the value on the right.
    const valueText = r.value ? clean(r.value, 22) : '';
    const valueW = valueText ? widthAt(ctx, valueText, 36) : 0;
    const titleRoom = Math.max(300, 1035 - valueW - 255 - 28);
    text(ctx, clean(r.title, 36), 255, y + 50,
      fit(ctx, clean(r.title, 36), titleRoom, 40));
    if (r.sub) text(ctx, clean(r.sub, 58), 255, y + 92,
      fit(ctx, clean(r.sub, 58), titleRoom, 27),
      { bold: false, color: '#a9c8ee', glow: false });
    if (valueText) {
      ctx.textAlign = 'right';
      text(ctx, valueText, 1035, y + 66, 36, { color: '#8fd0ff' });
      ctx.textAlign = 'left';
    }
  });
  if (!rows.length) text(ctx, 'Nothing here yet.', 110, 160, 34, { bold: false });
  if (footer) {
    // Footer on its own line below a divider, never over a row.
    ctx.strokeStyle = 'rgba(96,180,255,0.35)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(92, 462); ctx.lineTo(1068, 462); ctx.stroke();
    text(ctx, clean(footer, 72), 110, 494,
      fit(ctx, clean(footer, 72), 940, 27), { color: '#8fd0ff' });
  }
  return png(cv);
}

// Guild invite card (da template 2048x1152, 2026-12-30): every
// filled detail sits exactly in its placeholder — pfps clipped
// inside the rings, names/ranks/guild centered in their bars
// (textBaseline middle at the measured bar centers), join and
// invited-by names right after their printed labels. One font
// family for all filled text; long/Hindi names shrink to fit.
export function guildInviteCardPng({ inviterName = '', inviterRank = 'E',
  inviterAvatar = null, inviteeName = '', inviteeRank = 'E',
  inviteeAvatar = null, guildName = '' } = {}) {
  setup();
  const W = 2048, H = 1152;
  const cv = createCanvas(W, H), ctx = cv.getContext('2d');
  ctx.drawImage(guildInviteTemplate, 0, 0, W, H);
  const drawPfp = (pic, cx, cy, r) => {
    if (!pic) return;
    try {
      const img = new Image(); img.src = pic;
      const side = Math.min(img.width, img.height);
      ctx.save();
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
      ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2,
        side, side, cx - r, cy - r, r * 2, r * 2);
      ctx.restore();
    } catch { /* template silhouette stays */ }
  };
  drawPfp(inviterAvatar, 1138, 368, 104);
  drawPfp(inviteeAvatar, 1712, 368, 104);
  // Template bars are AI-drawn and not perfectly level, so text
  // centered on them still looked off (da, 2026-12-30). Redraw
  // clean bars on an exact grid over the placeholders and center
  // every detail in OUR bars — alignment is then exact by
  // construction, same purple glass style as the template.
  const bar = (x, y, w, h, r = 18) => {
    ctx.save();
    ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
    ctx.fillStyle = '#0c0618'; ctx.fill();
    ctx.strokeStyle = 'rgba(168,85,247,0.85)'; ctx.lineWidth = 2;
    ctx.shadowColor = 'rgba(147,51,234,0.8)'; ctx.shadowBlur = 12;
    ctx.stroke(); ctx.restore();
  };
  bar(925, 484, 426, 78); bar(1499, 484, 426, 78);      // names
  bar(990, 562, 296, 76); bar(1564, 562, 296, 76);      // ranks
  bar(975, 774, 875, 100, 22);                            // guild
  bar(815, 934, 1110, 102, 22);                           // join
  bar(1090, 1036, 645, 80);                              // invited by
  ctx.textBaseline = 'middle';
  const centered = (str, cx, cy, maxW, size, color = '#ffffff') => {
    const t = clean(str, 40);
    ctx.textAlign = 'center';
    text(ctx, t, cx, cy, fit(ctx, t, maxW, size),
      { color, glowColor: 'rgba(147,51,234,0.9)' });
  };
  const afterLabel = (str, x, cy, maxW, size) => {
    const t = clean(str, 40);
    ctx.textAlign = 'left';
    text(ctx, t, x, cy, fit(ctx, t, maxW, size),
      { color: '#ffffff', glowColor: 'rgba(147,51,234,0.9)' });
  };
  centered(inviterName, 1138, 527, 380, 42);
  centered(inviteeName, 1712, 527, 380, 42);
  centered(`Rank ${clean(inviterRank, 8)}`, 1138, 604, 250, 36, '#d8b4fe');
  centered(`Rank ${clean(inviteeRank, 8)}`, 1712, 604, 250, 36, '#d8b4fe');
  centered(guildName, 1412, 823, 800, 56, '#d8b4fe');
  // Join / invited-by bars are redrawn whole, labels included,
  // so label and value share one exact baseline.
  ctx.textAlign = 'left';
  text(ctx, 'Join:  /guild join', 860, 989, 44,
    { color: '#c4b5fd', glowColor: 'rgba(147,51,234,0.9)' });
  text(ctx, 'name:', 1272, 989, 44,
    { color: '#a855f7', glowColor: 'rgba(147,51,234,0.9)' });
  afterLabel(guildName, 1440, 989, 460, 44);
  text(ctx, 'Invited by:', 1125, 1075, 40,
    { color: '#c4b5fd', glowColor: 'rgba(147,51,234,0.9)' });
  afterLabel(inviterName, 1380, 1075, 330, 42);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  return png(cv);
}
