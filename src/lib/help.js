// Paginated /help — pure page/state helpers (no discord.js).
// Visibility levels: 0 member, 1 staff, 2 admin. Staff/admin pages are
// never included in a member's page list, overview included.
import { SEP, bullets, polishedBody, section } from './ui.js';

export const HELP_TTL_MS = 15 * 60_000;
export const HELP_LEVEL = { member: 0, staff: 1, admin: 2 };

const cmd = (name, use) => `**\`${name}\`** — ${use}`;

// Page definitions. `level` is the minimum visibility level.
export const HELP_PAGES = [
  {
    id: 'overview', title: 'Overview', level: 0, emoji: '🧭',
    intro: 'Welcome to Desire.\n\nChoose a category below to see its commands.',
    overview: true,
  },
  {
    id: 'member', title: 'Member', level: 0, emoji: '⭐',
    intro: 'Your level, profile and place in Desire.',
    lines: [
      cmd('/profile show [user]', 'hunter card: rank, level, streak, coins, guild'),
      cmd('/profile edit', 'edit the card perks you bought (free)'),
      cmd('/quest', 'today\'s quest list (first time: pick your goals)'),
      cmd('/quest-list', 'quest options: pick your goals for tomorrow'),
      cmd('/coins shop', 'spend coins on card perks'),
      cmd('/guild create', 'make a group with friends'),
      cmd('/leaderboard', 'top members by XP'),
      cmd('/supporter', 'your supporter progress'),
    ],
    note: 'Game commands live in #cmds: quest, quest-list, profile, coins, guild.',
  },
  {
    id: 'progress', title: 'Progress & Partner', level: 0, emoji: '🔥',
    intro: 'Show up daily, and find someone to grow with.',
    lines: [
      cmd('/streak show [user]', 'your progress streak'),
      cmd('/streak leaderboard', 'top progress streaks'),
      cmd('/partner looking', 'turn the looking-for-partner role on'),
      cmd('/partner found', 'role off, and your partner posts close'),
    ],
    note: 'Only a photo in #progress on consecutive days counts for streak — text messages do not count. Partner commands have a 5 minute cooldown.',
    links: [['Post progress', 'progress'], ['Find a partner', 'partner']],
  },
  {
    id: 'support', title: 'Support & Tickets', level: 0, emoji: '🆘',
    intro: 'Need help? Post in #help or open a private ticket.',
    lines: [
      cmd('/report [reason]', 'open a private support ticket'),
    ],
    note: 'For advice and second opinions, post in #advice. For study and life problems, post in #help. Free guides and courses live in #resources.\n\nLinks are allowed only in #promotion — one post every 24 hours. Links in every other channel are removed.\n\nInside a ticket, do not ping staff — support will reach out as fast as they can. Tickets: 10 minute gap, max 3 per day.',
    links: [['Get advice', 'advice'], ['Get help', 'help'], ['Free resources', 'resources']],
  },
  {
    id: 'utility', title: 'Translate & Utility', level: 0, emoji: '🌐',
    intro: 'Small tools, only you see the reply.',
    lines: [
      cmd('/translate <text>', 'translate to English'),
      cmd('Right-click a message → Apps → Translate to English', 'translate that message'),
      cmd('/ping', 'bot latency'),
      cmd('/stats', 'your level, XP, coins, streak and quests done'),
      cmd('/help', 'show this help'),
    ],
    note: 'Prefix also works for utility: `!ping`, `!stats`, `!help`.',
  },
  {
    id: 'music', title: 'Music', level: 0, emoji: '🎧',
    intro: 'Music is paused for now — working on it. It will be back soon.',
    lines: [
      cmd('/play <song>', 'play or queue a song'),
      cmd('/skip · /stop · /pause · /resume', 'playback controls'),
      cmd('/queue', 'show the queue'),
      cmd('/volume <0-150>', 'set volume'),
      cmd('/nowplaying · /loop · /shuffle', 'now playing, loop mode, shuffle'),
    ],
    note: 'While music is paused, every music command replies with the working-on-it message.',
  },
  {
    id: 'staff', title: 'Staff', level: 1, emoji: '🛡️',
    intro: 'Staff tools. Each command also needs its matching Discord permission.',
    lines: [
      cmd('/purge <amount> [user] [bots]', 'clear messages, max 1000'),
      cmd('/ban <user> [reason] [delete-days]', 'ban a member'),
      cmd('/kick <user> [reason]', 'kick a member'),
      cmd('/timeout <user> <duration> [reason]', 'timeout — 10m, 1h, 7d'),
      cmd('/untimeout <user>', 'remove a timeout'),
      cmd('/warn <user> [reason]', 'warn a member, they get a DM'),
      cmd('/warnings show|clear <user>', 'warning history'),
      cmd('/announce <message> [channel] [ping]', 'post an announcement, default #news'),
      cmd('/embed type:welcome|leave|greet', 'edit that message with live preview, then save'),
      cmd('/slowmode <seconds> · /lock · /unlock', 'channel controls'),
      cmd('/247', 'music 24/7 toggle, while music is paused it replies working-on-it'),
    ],
    note: 'Prefix works too: `!purge 100`, `!ban @user reason`, `!timeout @user 1h`, `!lock`. Every action logs once to #mod-logs.',
  },
  {
    id: 'admin', title: 'Admin', level: 2, emoji: '👑',
    intro: 'Admin and owner only.',
    lines: [
      cmd('/level set|add|remove <user> <levels>', 'set/add/remove levels, roles + nickname sync'),
      cmd('/level reset <user>', 'reset one member to level 0 / Rank E'),
      cmd('/level reset-all confirm:true', 'reset everyone to level 0 / Rank E, roles + nicknames sync'),
      cmd('/level test [user] [rank] [post]', 'test the rank-up card, no XP/role change'),
      cmd('/quest-test', 'preview the quest card, no XP/coins or quest change'),
      cmd('/xp add|remove|set <user> <amount>', 'change a member\'s XP, level roles sync'),
      cmd('/setlevel <user> <level>', 'set a member\'s level directly'),
    ],
    note: 'XP changes sync rank roles and nicknames automatically.',
  },
];

export const helpPagesFor = (level = 0) =>
  HELP_PAGES.filter(p => p.level <= Math.max(0, Math.min(2, level | 0)));

export const clampPage = (pages, page) =>
  Math.max(0, Math.min(pages.length - 1, page | 0));

// Render one page: { title, description, footer, page, total, id, links }
export function helpPage(level = 0, page = 0) {
  const pages = helpPagesFor(level);
  const index = clampPage(pages, page);
  const p = pages[index];
  const sections = [p.intro];
  if (p.overview) {
    sections.push(section('Categories', bullets(pages.slice(1).map((x) =>
      `${x.emoji} **${x.title}**`))));
    sections.push('Slash commands live in #cmds unless a category says otherwise.');
  } else {
    sections.push(section(`${p.emoji} Commands`, bullets(p.lines)));
    if (p.note) sections.push(p.note);
  }
  return {
    id: p.id,
    title: `Help — ${p.title}`,
    description: polishedBody(sections),
    footer: `${index + 1} of ${pages.length} • Desire`,
    page: index,
    total: pages.length,
    links: p.links || [],
    overview: !!p.overview,
  };
}

// --- Pagination state, encoded in the customId so it survives restarts.
// help:v1:<ownerId>:<level>:<page>:<issuedAtBase36>:<action>
// action: prev | next | home | select (select carries target in values)
export const helpCustomId = ({ ownerId, level = 0, page = 0, issuedAt = Date.now(), action }) =>
  `help:v1:${ownerId}:${level}:${page}:${issuedAt.toString(36)}:${action}`;

export function parseHelpCustomId(customId) {
  const m = String(customId || '').match(/^help:v1:(\d+):([0-2]):(\d+):([0-9a-z]+):(prev|next|home|select)$/);
  if (!m) return null;
  return {
    ownerId: m[1], level: Number(m[2]), page: Number(m[3]),
    issuedAt: parseInt(m[4], 36), action: m[5],
  };
}

export const isHelpCustomId = (customId) => !!parseHelpCustomId(customId);

// Resolve a button/select press to the next page, or a clean error.
// currentLevel is recomputed live so a demoted member can never keep
// browsing staff pages from an old message.
export function resolveHelpPress(state, { userId, currentLevel = 0, selectValue = null, now = Date.now() } = {}) {
  if (!state) return { error: 'expired' };
  if (state.ownerId !== String(userId)) return { error: 'not-yours' };
  if (!state.issuedAt || now - state.issuedAt > HELP_TTL_MS) return { error: 'expired' };
  const pages = helpPagesFor(currentLevel);
  let page = clampPage(pages, state.page);
  if (state.action === 'prev') page = clampPage(pages, page - 1);
  else if (state.action === 'next') page = clampPage(pages, page + 1);
  else if (state.action === 'home') page = 0;
  else if (state.action === 'select') {
    const target = pages.findIndex(p => p.id === selectValue);
    if (target < 0) return { error: 'expired' };
    page = target;
  }
  return { page, level: currentLevel, issuedAt: state.issuedAt };
}

// Button/select specs for one page. quickSpecs are extra row specs
// (overview map/guide/partner/help, category links) built by the module.
export function helpComponents({ ownerId, level = 0, page = 0, issuedAt = Date.now(), quickSpecs = [] }) {
  const pages = helpPagesFor(level);
  const index = clampPage(pages, page);
  const id = (action) => helpCustomId({ ownerId, level, page: index, issuedAt, action });
  const rows = [
    [{
      kind: 'select',
      customId: id('select'),
      placeholder: 'Choose a category',
      options: pages.map((p, i) => ({
        label: p.title, value: p.id,
        description: `${p.title} commands`,
        default: i === index,
      })),
    }],
    [
      { kind: 'action', customId: id('prev'), label: 'Previous', style: 'Secondary', disabled: index === 0 },
      { kind: 'action', customId: id('home'), label: 'Home', style: 'Primary', disabled: index === 0 },
      { kind: 'action', customId: id('next'), label: 'Next', style: 'Secondary', disabled: index === pages.length - 1 },
    ],
  ];
  const quick = (quickSpecs || []).filter(Boolean).slice(0, 5);
  if (quick.length) rows.push(quick);
  return rows;
}

export { SEP };
