// Solo Leveling system cards, clear words, smooth font (no pixel font).
// Hunter card: empty aesthetic template (boxes/rank places kept) with
// profile, name, level, rank, streak, XP overlaid per player.
// Quest card: same system style, quest + reward overlaid.
import { createCanvas, Image, GlobalFonts } from '@napi-rs/canvas';
import { HUNTER_TEMPLATE_B64, RANKUP_TEMPLATE_B64, FONT_BOLD_B64, FONT_REG_B64 } from './cardAssets.js';

let ready = false, template = null, rankUpTemplate = null;
function setup() {
  if (ready) return;
  GlobalFonts.register(Buffer.from(FONT_BOLD_B64, 'base64'), 'DesireBold');
  GlobalFonts.register(Buffer.from(FONT_REG_B64, 'base64'), 'DesireSans');
  template = new Image();
  template.src = Buffer.from(HUNTER_TEMPLATE_B64, 'base64');
  rankUpTemplate = new Image();
  rankUpTemplate.src = Buffer.from(RANKUP_TEMPLATE_B64, 'base64');
  ready = true;
}
const clean = (v, max = 24) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max) || 'member';
function text(ctx, str, x, y, size, { bold = true, color = '#f5faff', glow = true } = {}) {
  ctx.font = `${size}px ${bold ? 'DesireBold' : 'DesireSans'}`;
  if (glow) { ctx.shadowColor = 'rgba(60,160,255,0.9)'; ctx.shadowBlur = 12; }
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

export function questCardPng({ username, quest = '', xp = 50, coins = 20,
  rank = 'E', goal = '', done = false } = {}) {
  setup();
  const W = 1160, H = 544;
  const cv = createCanvas(W, H), ctx = cv.getContext('2d');
  ctx.drawImage(template, 0, 0, W, H);
  // Dark panel over the stat area so quest text stays clear.
  ctx.fillStyle = 'rgba(3,8,24,0.97)';
  ctx.beginPath(); ctx.roundRect(400, 60, 720, 424, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(96,200,255,0.8)'; ctx.lineWidth = 2; ctx.stroke();
  text(ctx, 'NOTIFICATION', 440, 120, 24, { color: '#96c8f0' });
  text(ctx, done ? 'QUEST COMPLETE' : 'DAILY QUEST', 440, 185, 52);
  text(ctx, clean(username, 20), 440, 235, 30, { bold: false, color: '#cfe6ff' });
  // Wrap quest text, smooth font.
  const words = clean(quest, 180).split(' ');
  const lines = []; let line = '';
  ctx.font = '34px DesireSans';
  for (const w of words) {
    if (ctx.measureText(line + ' ' + w).width > 640 && line) { lines.push(line); line = w; }
    else line = line ? line + ' ' + w : w;
  }
  if (line) lines.push(line);
  lines.slice(0, 4).forEach((l, i) =>
    text(ctx, l, 440, 300 + i * 46, 34, { bold: false, glow: false }));
  text(ctx, done ? 'New quest tomorrow.' : `Reward: +${xp} XP   +${coins} coins`,
    440, 455, 30, { color: '#8fd0ff' });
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
