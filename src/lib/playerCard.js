// Desire cards: da's /profile hunter card (kept, da loves it),
// his specialized panels (text only in the space he left), the
// purple-frame guide/profile-edit cards, welcome + guild invite.
import { createCanvas, Image, GlobalFonts } from '@napi-rs/canvas';
import { HUNTER_TEMPLATE_B64, QUEST_FRAME_B64,
  FONT_BOLD_B64, FONT_REG_B64, QUEST_FONT_DISPLAY_B64,
  QUEST_FONT_BODY_B64, FONT_DEVANAGARI_B64,
  FONT_DEVANAGARI_BOLD_B64, GUILD_INVITE_B64,
  WELCOME_TEMPLATE_B64, QUEST_PANEL_B64, RANKUP_PANEL_B64,
  LEVELUP_PANEL_B64, STREAK_PANEL_B64, SHOP_PANEL_B64,
  GUILD_INFO_PANEL_B64, TOP_GUILDS_PANEL_B64,
  LEADERBOARD_PANEL_B64, SUPPORTER_PANEL_B64, HELP_PANEL_B64,
  STATS_PANEL_B64, QUEST_LIST_PANEL_B64, COINS_PANEL_B64 } from './cardAssets.js';

let ready = false, template = null, questFrame = null, guildInviteTemplate = null, welcomeTemplate = null;
let questPanel = null, rankUpPanel = null, levelUpPanel = null, streakPanel = null, shopPanel = null;
let guildInfoPanel = null, topGuildsPanel = null, leaderboardPanel = null;
let supporterPanel = null, helpPanel = null, statsPanel = null;
let questListPanel = null, coinsPanel = null;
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
  guildInviteTemplate = new Image();
  guildInviteTemplate.src = Buffer.from(GUILD_INVITE_B64, 'base64');
  welcomeTemplate = new Image();
  welcomeTemplate.src = Buffer.from(WELCOME_TEMPLATE_B64, 'base64');
  const panel = (b64) => { const i = new Image();
    i.src = Buffer.from(b64, 'base64'); return i; };
  questPanel = panel(QUEST_PANEL_B64);
  rankUpPanel = panel(RANKUP_PANEL_B64);
  levelUpPanel = panel(LEVELUP_PANEL_B64);
  streakPanel = panel(STREAK_PANEL_B64);
  shopPanel = panel(SHOP_PANEL_B64);
  guildInfoPanel = panel(GUILD_INFO_PANEL_B64);
  topGuildsPanel = panel(TOP_GUILDS_PANEL_B64);
  leaderboardPanel = panel(LEADERBOARD_PANEL_B64);
  supporterPanel = panel(SUPPORTER_PANEL_B64);
  helpPanel = panel(HELP_PANEL_B64);
  statsPanel = panel(STATS_PANEL_B64);
  questListPanel = panel(QUEST_LIST_PANEL_B64);
  coinsPanel = panel(COINS_PANEL_B64);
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
  const templateImg = { quest: questPanel, rankUp: rankUpPanel,
    levelUp: levelUpPanel, streak: streakPanel, shop: shopPanel,
    guildInfo: guildInfoPanel, topGuilds: topGuildsPanel,
    leaderboard: leaderboardPanel, supporter: supporterPanel,
    help: helpPanel, stats: statsPanel, questList: questListPanel,
    coins: coinsPanel }[key];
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
  coins = 20, rank = 'E', done = false, avatar = null,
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
    // da: tasks don't fit the bar — point to the command instead.
    put('Use /quest-list to see', 1140, 532, 545, 30);
  }
  put(`+${xp} XP · +${coins} coins${proofNote && !done ? ' · no proof, no XP' : ''}`,
    1180, 628, 500, 28);
  return finish();
}

// Rank up panel: name bar, Rank [old] -> [new] boxes.
export function rankUpCardPng({ username, level = 0, oldRank = '',
  rank = 'E', xp = 0, xpNext = 1000, avatar = null } = {}) {
  const { put, done } = panelStage('rankUp');
  put(clean(username, 32), 1065, 472, 670, 44);
  put(clean(oldRank || rank, 8), 965, 595, 190, 44);
  put(clean(rank, 8), 1297, 595, 215, 44);
  return done();
}

// Level up panel: name bar, Level [old] -> [new], XP bar.
export function levelUpCardPng({ username, oldLevel = 0, level = 0,
  xp = 0, xpNext = 0 } = {}) {
  const { put, done } = panelStage('levelUp');
  put(clean(username, 32), 1065, 447, 680, 42);
  put(String(oldLevel), 950, 545, 220, 42);
  put(String(level), 1292, 545, 235, 42);
  const xpText = xpNext > 0
    ? `${Number(xp).toLocaleString('en-US')} / ${Number(xpNext).toLocaleString('en-US')}`
    : `${Number(xp).toLocaleString('en-US')} total`;
  put(xpText, 1100, 642, 610, 38);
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

// Shop panel: rows as printed (1, 3, 4) — item name left on the
// line, price/OWNED right. Page items only; buy buttons below
// the embed keep every item buyable.
export function shopFrameCardPng({ coins = 0, items = [], owned = [] } = {}) {
  const { put, done } = panelStage('shop');
  const rowsY = [430, 520, 610];
  items.slice(0, 3).forEach((item, i) => {
    const y = rowsY[i];
    const isOwned = owned.includes(item.id);
    const price = isOwned ? 'OWNED ✓'
      : `${Number(item.price).toLocaleString('en-US')} coins`;
    put(clean(item.name, 34), 800, y, 390, 34, 'left');
    put(price, 1395, y, 210, 32, 'right',
      isOwned ? '#cbb98f' : PANEL_CREAM);
  });
  return done();
}

// Guild info panel: Guild / Leader / Members / Level lines.
export function guildInfoCardPng({ name = 'Guild', leader = '',
  members = 0, level = 0, xp = 0 } = {}) {
  const { put, done } = panelStage('guildInfo');
  put(clean(name, 40), 1115, 442, 520, 38);
  put(clean(leader || 'member', 32), 1115, 529, 520, 36);
  put(String(members), 1115, 615, 520, 36);
  put(`${level} · ${Number(xp).toLocaleString('en-US')} XP`,
    1115, 695, 520, 36);
  return done();
}

// Top guilds panel: rows 1-5, guild name left, XP right.
export function topGuildsCardPng({ rows = [] } = {}) {
  const { put, done } = panelStage('topGuilds');
  const rowsY = [423, 490, 556, 623, 690];
  rows.slice(0, 5).forEach((r, i) => {
    put(clean(r.name, 40), 790, rowsY[i], 400, 34, 'left');
    put(`${Number(r.xp || 0).toLocaleString('en-US')} XP`,
      1420, rowsY[i], 220, 32, 'right', '#cbb98f');
  });
  if (!rows.length) put('No guilds yet', 790, rowsY[0], 400, 34, 'left');
  return done();
}

// Leaderboard panel: rows 1-5 of the current page, name left,
// level + XP right.
export function leaderboardCardPng({ rows = [] } = {}) {
  const { put, done } = panelStage('leaderboard');
  const rowsY = [333, 428, 523, 618, 710];
  rows.slice(0, 5).forEach((r, i) => {
    put(clean(r.name, 36), 790, rowsY[i], 380, 34, 'left');
    put(`Lv ${r.level} · ${Number(r.xp || 0).toLocaleString('en-US')} XP`,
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
  'profile show — your hunter card',
  'streak show — your progress streak',
  'guild — your group, top guilds',
  'coins shop — spend coins on perks',
];
export function helpCardPng({ commands = HELP_PANEL_COMMANDS } = {}) {
  const { put, done } = panelStage('help');
  const rowsY = [412, 480, 547, 614, 681];
  commands.slice(0, 5).forEach((c, i) =>
    put(clean(c, 60), 815, rowsY[i], 600, 32, 'left'));
  return done();
}

// Your-stats panel: Level / XP / Coins / Streak / Quests done.
export function statsCardPng({ level = 0, xp = 0, coins = 0,
  streak = 0, questsDone = 0 } = {}) {
  const { put, done } = panelStage('stats');
  const rowsY = [425, 492, 558, 625, 692];
  const vals = [String(level),
    Number(xp).toLocaleString('en-US'),
    Number(coins).toLocaleString('en-US'),
    `${streak} day${streak === 1 ? '' : 's'}`,
    String(questsDone)];
  vals.forEach((v, i) => put(v, 1120, rowsY[i], 520, 36));
  return done();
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
  // QUEST LIST panel (da, 2026-12-30): 8 printed lines, two
  // columns of goal names = all 16 goals, selected ticked and
  // bright, rest muted. Select buttons below stay as they were.
  const picked = new Set(selected || (goal ? [goal] : []));
  const { put, done } = panelStage('questList');
  const labelOf = (id) => id ? id[0].toUpperCase() + id.slice(1) : '';
  const rowsY = [387, 437, 486, 534, 582, 630, 678, 726];
  goals.slice(0, 16).forEach((b, i) => {
    const id = typeof b === 'string' ? b : b.id;
    const label = typeof b === 'string' ? labelOf(b) : b.label;
    const isPicked = picked.has(id);
    put(isPicked ? `✓ ${label}` : label,
      i % 2 ? 1055 : 720, rowsY[Math.floor(i / 2)], 315, 28, 'left',
      isPicked ? PANEL_CREAM : '#9a8f7a');
  });
  return done();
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

// Coins panel (da, 2026-12-30): amount big in the top bar,
// earned-today value in the bottom box. Image untouched.
export function coinsCardPng({ username, coins = 0, earnedToday = 0,
    avatar = null } = {}) {
  const { put, done } = panelStage('coins');
  put(Number(coins).toLocaleString('en-US'), 1068, 444, 620, 64);
  put(`+${Number(earnedToday).toLocaleString('en-US')}`, 1181, 686, 400, 38);
  return done();
}

// Welcome card (da template 1455x727, 2026-12-30): member pfp
// clipped in the circle, username centered in the top bar,
// member count after "Member #", @username in the bottom bar.
// Template bars are AI-drawn, so clean bars are redrawn on an
// exact grid over the placeholders (same as guild invite) and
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
