// Solo Leveling system cards, clear words, smooth font (no pixel font).
// Hunter card: empty aesthetic template (boxes/rank places kept) with
// profile, name, level, rank, streak, XP overlaid per player.
// Quest card: da's purple neon frame, round pfp top-center with a
// rounded neon border, quest text inside the frame.
import { createCanvas, Image, GlobalFonts } from '@napi-rs/canvas';
import { HUNTER_TEMPLATE_B64, RANKUP_TEMPLATE_B64, QUEST_FRAME_B64,
  FONT_BOLD_B64, FONT_REG_B64, QUEST_FONT_DISPLAY_B64,
  QUEST_FONT_BODY_B64 } from './cardAssets.js';

let ready = false, template = null, rankUpTemplate = null, questFrame = null;
function setup() {
  if (ready) return;
  GlobalFonts.register(Buffer.from(FONT_BOLD_B64, 'base64'), 'DesireBold');
  GlobalFonts.register(Buffer.from(FONT_REG_B64, 'base64'), 'DesireSans');
  // Quest card fonts (da, 2026-12-30): cleaner/premium than DejaVu.
  GlobalFonts.register(Buffer.from(QUEST_FONT_DISPLAY_B64, 'base64'), 'QuestDisplay');
  GlobalFonts.register(Buffer.from(QUEST_FONT_BODY_B64, 'base64'), 'QuestBody');
  template = new Image();
  template.src = Buffer.from(HUNTER_TEMPLATE_B64, 'base64');
  rankUpTemplate = new Image();
  rankUpTemplate.src = Buffer.from(RANKUP_TEMPLATE_B64, 'base64');
  questFrame = new Image();
  questFrame.src = Buffer.from(QUEST_FRAME_B64, 'base64');
  ready = true;
}
const clean = (v, max = 24) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max) || 'member';
function text(ctx, str, x, y, size, { bold = true, color = '#f5faff', glow = true,
  glowColor = 'rgba(60,160,255,0.9)' } = {}) {
  ctx.font = `${size}px ${bold ? 'DesireBold' : 'DesireSans'}`;
  if (glow) { ctx.shadowColor = glowColor; ctx.shadowBlur = 12; }
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
  ctx.shadowBlur = 0;
}
function fit(ctx, str, maxW, size) {
  let s = size;
  ctx.font = `${s}px DesireBold`;
  while (ctx.measureText(str).width > maxW && s > 18) { s -= 2; ctx.font = `${s}px DesireBold`; }
  return s;
}

// avatar: optional Buffer of the player's profile picture.
export function hunterCardPng({ username, level = 0, rank = 'E', streak = 0,
  xp = 0, xpNext = 500, coins = 0, guild = '', avatar = null } = {}) {
  setup();
  const W = 1160, H = 544, S = W / 2320;
  const cv = createCanvas(W, H), ctx = cv.getContext('2d');
  ctx.drawImage(template, 0, 0, W, H);
  if (avatar) {
    try {
      const img = new Image(); img.src = avatar;
      ctx.save();
      ctx.beginPath(); ctx.arc(400 * S, 470 * S, 235 * S, 0, Math.PI * 2); ctx.clip();
      ctx.drawImage(img, 165 * S, 235 * S, 470 * S, 470 * S);
      ctx.restore();
    } catch { /* silhouette stays */ }
  }
  const name = clean(username, 20);
  text(ctx, name, 862 * S, 345 * S, fit(ctx, name, 900 * S, 112 * S));
  text(ctx, String(level), 1012 * S, 532 * S, 58 * S);
  text(ctx, clean(rank, 4), 1318 * S, 522 * S, 52 * S, { color: '#aae1ff' });
  text(ctx, clean(rank, 4), 1438 * S, 532 * S, 58 * S);
  text(ctx, String(streak), 1792 * S, 532 * S, 58 * S);
  text(ctx, 'days', 1860 * S, 532 * S, 42 * S, { bold: false, color: '#e6f0ff' });
  const pct = xpNext > 0 ? Math.max(0, Math.min(100, Math.round(xp / xpNext * 100))) : 0;
  text(ctx, String(xp), 952 * S, 668 * S, 52 * S);
  text(ctx, `/ ${xpNext}`, 1085 * S, 668 * S, 46 * S, { bold: false, color: '#96b4dc' });
  text(ctx, `${pct}%`, 1935 * S, 662 * S, 34 * S, { bold: false, color: '#96b4dc', glow: false });
  if (pct > 0) {
    const bw = 1080 * S * pct / 100;
    ctx.fillStyle = 'rgba(30,130,255,0.95)';
    ctx.beginPath(); ctx.roundRect(868 * S, 700 * S, bw, 48 * S, 10 * S); ctx.fill();
  }
  text(ctx, clean(guild || 'Desire', 18), 1115 * S, 912 * S, 48 * S);
  return cv.toBuffer('image/png');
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
  const name = clean(username, 20);
  text(ctx, name, 565 * S, 408 * S, fit(ctx, name, 1000 * S, 88 * S));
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
  const cover = ctx.createLinearGradient(2028 * S, 660 * S, 2276 * S, 752 * S);
  cover.addColorStop(0, '#071c42'); cover.addColorStop(1, '#04122e');
  ctx.fillStyle = cover;
  ctx.beginPath(); ctx.roundRect(2028 * S, 660 * S, 248 * S, 92 * S, 12 * S); ctx.fill();
  const nums = xpNext > 0 ? `${xp} / ${xpNext}` : 'MAX';
  ctx.textAlign = 'right';
  text(ctx, nums, 2258 * S, 724 * S, fit(ctx, nums, 218 * S, 44 * S),
    { color: '#cfe6ff' });
  ctx.textAlign = 'left';
  return cv.toBuffer('image/png');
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
  note = '', proofNote = '' } = {}) {
  setup();
  // Taller/wider horizontal version of the same purple frame
  // (da, 2026-12-30): the 4-item DO THIS list needs the height.
  // Frame art is slice-stretched — top/bottom neon bars keep
  // their thickness, only the dark middle band grows.
  const W = 1600, H = 1040, cx = W / 2;
  const cv = createCanvas(W, H), ctx = cv.getContext('2d');
  const fw = questFrame.width, fh = questFrame.height, bar = 100;
  ctx.drawImage(questFrame, 0, 0, fw, bar, 0, 0, W, bar * 2);
  ctx.drawImage(questFrame, 0, bar, fw, fh - bar * 2,
    0, bar * 2, W, H - bar * 4);
  ctx.drawImage(questFrame, 0, fh - bar, fw, bar, 0, H - bar * 2, W, bar * 2);
  // Soft dark panel inside the frame, exactly centered, so text
  // stays readable over the frame art; neon bars stay visible.
  ctx.fillStyle = 'rgba(8,0,26,0.55)';
  ctx.beginPath(); ctx.roundRect(176, 152, W - 352, H - 224, 26); ctx.fill();
  ctx.strokeStyle = 'rgba(192,132,252,0.35)'; ctx.lineWidth = 2; ctx.stroke();

  const purple = 'rgba(168,85,247,0.95)';
  const DISPLAY = 'QuestDisplay, DesireBold', BODY = 'QuestBody, DesireSans';
  // Centered text with middle baseline: y is the optical center.
  const center = (str, y, size, { font = BODY, color = '#ffffff',
    glow = false, spacing = 0 } = {}) => {
    ctx.font = `${size}px ${font}`;
    try { ctx.letterSpacing = `${spacing}px`; } catch {}
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (glow) { ctx.shadowColor = purple; ctx.shadowBlur = 16; }
    ctx.fillStyle = color;
    // letterSpacing adds space after the last glyph; shift half of
    // it back so the visible text stays exactly centered.
    ctx.fillText(str, cx + spacing / 2, y);
    ctx.shadowBlur = 0;
    try { ctx.letterSpacing = '0px'; } catch {}
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  };
  // Balanced wrap: wrap at maxW, then narrow the width as far as
  // possible without adding a line, so lines end up even lengths.
  const wrap = (str, size, font, maxW, maxLines) => {
    ctx.font = `${size}px ${font}`;
    const at = (w) => {
      const out = []; let line = '';
      for (const word of str.split(' ')) {
        if (line && ctx.measureText(`${line} ${word}`).width > w) {
          out.push(line); line = word;
        } else line = line ? `${line} ${word}` : word;
      }
      if (line) out.push(line);
      return out;
    };
    let lines = at(maxW);
    if (lines.length > 1 && lines.length <= maxLines) {
      let lo = maxW / 2, hi = maxW;
      for (let i = 0; i < 12; i++) {
        const mid = (lo + hi) / 2;
        if (at(mid).length === lines.length) hi = mid; else lo = mid;
      }
      lines = at(hi);
    }
    if (lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
      lines[maxLines - 1] = lines[maxLines - 1].replace(/\s+\S+$/, '') + '…';
    }
    return lines;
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
    center(clean(username, 1).toUpperCase(), pfpY + 2, 80,
      { font: DISPLAY, color: '#f5f3ff' });
  }
  // Rounded border: bright neon ring + thin light inner ring.
  ctx.beginPath(); ctx.arc(cx, pfpY, pfpR + 4, 0, Math.PI * 2);
  ctx.strokeStyle = '#c084fc'; ctx.lineWidth = 7;
  ctx.shadowColor = purple; ctx.shadowBlur = 22; ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.beginPath(); ctx.arc(cx, pfpY, pfpR - 2, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(245,243,255,0.85)'; ctx.lineWidth = 3; ctx.stroke();

  // Title block: title, sub line, small centered divider. The sub
  // line carries the one small status line (quest count, or the
  // completion note) so the list below stays clean.
  center(done ? 'QUEST COMPLETE' : 'DAILY QUEST', 334, 54,
    { font: DISPLAY, color: '#faf5ff', glow: true, spacing: 6 });
  // Sub line is name + rank only (da, 2026-12-30): the list mixes
  // areas, so no goal label and no quest-count text.
  const sub = done && note ? clean(note, 90)
    : [clean(username, 20), rank ? `Rank ${clean(rank, 4)}` : '']
        .filter(Boolean).join('  ·  ');
  let subSize = 30;
  ctx.font = `${subSize}px ${BODY}`;
  while (ctx.measureText(sub).width > 1040 && subSize > 22) {
    subSize -= 2; ctx.font = `${subSize}px ${BODY}`;
  }
  center(sub, 380, subSize, { color: '#d8b4fe' });
  const div = ctx.createLinearGradient(cx - 110, 0, cx + 110, 0);
  div.addColorStop(0, 'rgba(192,132,252,0)');
  div.addColorStop(0.5, 'rgba(192,132,252,0.85)');
  div.addColorStop(1, 'rgba(192,132,252,0)');
  ctx.fillStyle = div; ctx.fillRect(cx - 110, 406, 220, 2);

  // DO THIS list (da, 2026-12-30): 4 real tasks only, no
  // paragraph clutter. Bullets left-aligned in a block centered
  // as a whole; long lines wrap with hanging indent. Proof is a
  // small note under the list, never a bulleted task — a proof
  // line stored by an older list is pulled out into that note.
  center('DO THIS', 436, 25,
    { font: DISPLAY, color: '#c4b5fd', spacing: 5 });
  const raw = clean(quest, 400);
  const splitAt = raw.indexOf(' Proof: ');
  // ﹒ (channel prefix) renders as a wide spaced dot in the card
  // font; · sits tight against the channel name instead.
  const allLines = (Array.isArray(lines) && lines.length
    ? lines.filter(l => String(l || '').trim())
        .map(l => clean(l, 170).replaceAll('﹒', '·'))
    : splitAt > 0
      ? [raw.slice(0, splitAt)]
      : [raw]);
  const proofLine = allLines.find(l => /^post a proof photo/i.test(l));
  const list = allLines.filter(l => l !== proofLine).slice(0, 4);
  const proofText = clean(proofNote, 120).replaceAll('﹒', '·') ||
    (proofLine ? `Note: ${proofLine[0].toLowerCase()}${proofLine.slice(1)}`
      .replace(/ for each task above$/, ' for each task') : '');
  // Shrink until the whole list fits between DO THIS and the
  // proof note — bank tasks are long, and a cut-off task cannot
  // be done.
  let listSize = 40, visual = [];
  for (;;) {
    visual = list.flatMap(l => wrap(l, listSize, BODY, 1160, 3)
      .map((w, i) => ({ text: w, bullet: i === 0 })));
    if (visual.length * (listSize + 13) <= 372 || listSize <= 24) break;
    listSize -= 2;
  }
  const lh = listSize + 13;
  ctx.font = `${listSize}px ${BODY}`;
  const blockW = Math.max(...visual.map(v =>
    ctx.measureText(v.text).width)) + 40;
  const blockX = cx - blockW / 2;
  visual.forEach((v, i) => {
    const y = 650 + (i - (visual.length - 1) / 2) * lh;
    ctx.font = `${listSize}px ${BODY}`;
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    if (v.bullet) {
      ctx.fillStyle = '#c084fc';
      ctx.shadowColor = purple; ctx.shadowBlur = 10;
      ctx.fillText('•', blockX, y);
      ctx.shadowBlur = 0;
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillText(v.text, blockX + 40, y);
    ctx.textBaseline = 'alphabetic';
  });

  // Proof note: small, muted, centered under the list — not a
  // task, no bullet.
  if (proofText)
    center(proofText, 862, 25, { color: '#c4b5fd' });

  // Reward pill: width from measured text + even padding, text
  // optically centered inside the pill, pill centered on the frame.
  const reward = `+${xp} XP  ·  +${coins} coins`;
  ctx.font = `34px ${DISPLAY}`;
  const pillW = Math.ceil(ctx.measureText(reward).width) + 88;
  const pillH = 60, pillY = 925 - pillH / 2;
  ctx.fillStyle = 'rgba(88,28,175,0.55)';
  ctx.beginPath(); ctx.roundRect(cx - pillW / 2, pillY, pillW, pillH, pillH / 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(216,180,254,0.8)'; ctx.lineWidth = 2; ctx.stroke();
  center(reward, 926, 34, { font: DISPLAY, color: '#f5d0fe', glow: true });
  return cv.toBuffer('image/png');
}

export function welcomeCardPng(name) {
  setup();
  const W = 1160, H = 544;
  const cv = createCanvas(W, H), ctx = cv.getContext('2d');
  ctx.drawImage(template, 0, 0, W, H);
  ctx.fillStyle = 'rgba(3,8,24,0.97)';
  ctx.beginPath(); ctx.roundRect(400, 90, 720, 364, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(96,200,255,0.8)'; ctx.lineWidth = 2; ctx.stroke();
  text(ctx, 'NOTIFICATION', 440, 170, 26, { color: '#96c8f0' });
  const n = clean(name, 20);
  text(ctx, `Welcome, ${n}`, 440, 265, fit(ctx, `Welcome, ${n}`, 640, 58));
  text(ctx, 'You are now a Player.', 440, 340, 36, { color: '#8fd0ff' });
  return cv.toBuffer('image/png');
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
    text(ctx, clean(l, 64), 345, 235 + i * 42, 30, { bold: false, glow: false }));
  if (footer) text(ctx, clean(footer, 64), 345, 478, 28, { color: '#8fd0ff' });
  return cv.toBuffer('image/png');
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
  if (sub) text(ctx, clean(sub, 70), 110, 232, 28, { bold: false, color: '#cfe6ff', glow: false });
  return cv.toBuffer('image/png');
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
    text(ctx, clean(r.title, 30), 255, y + 50, fit(ctx, clean(r.title, 30), 520, 40));
    if (r.sub) text(ctx, clean(r.sub, 58), 255, y + 92, 27,
      { bold: false, color: '#a9c8ee', glow: false });
    if (r.value) {
      ctx.textAlign = 'right';
      text(ctx, clean(r.value, 22), 1035, y + 66, 36, { color: '#8fd0ff' });
      ctx.textAlign = 'left';
    }
  });
  if (!rows.length) text(ctx, 'Nothing here yet.', 110, 160, 34, { bold: false });
  if (footer) {
    // Footer on its own line below a divider, never over a row.
    ctx.strokeStyle = 'rgba(96,180,255,0.35)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(92, 462); ctx.lineTo(1068, 462); ctx.stroke();
    text(ctx, clean(footer, 72), 110, 494, 27, { color: '#8fd0ff' });
  }
  return cv.toBuffer('image/png');
}
