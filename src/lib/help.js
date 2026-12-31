// Paginated /help — pure page/state helpers (no discord.js).
// Visibility levels: 0 member, 1 staff, 2 admin. Staff/admin pages are
// never included in a member's page list, overview included.
import { SEP, bullets, polishedBody, section } from './ui.js';

export const HELP_TTL_MS = 15 * 60_000;

const cmd = (name, use) => `**\`${name}\`** — ${use}`;

// Page definitions. `level` is the minimum visibility level.
// Exactly the 11 commands: 6 member, 3 staff, 2 admin.
export const HELP_PAGES = [
  {
    id: 'overview', title: 'Overview', level: 0, emoji: '🧭',
    intro: 'Welcome to Desire.\n\nChoose a category below to see its commands.',
    overview: true,
  },
  {
    id: 'member', title: 'Member', level: 0, emoji: '⭐',
    intro: 'Your quest, profile and place in Desire.',
    lines: [
      cmd('/quest', "today's quest list, built from the goals you chose in onboarding"),
      cmd('/profile [user]', 'hunter card: rank, level, streak'),
      cmd('/leaderboard', 'top members by XP'),
      cmd('/streak show [user]', 'your progress streak'),
      cmd('/streak leaderboard', 'top progress streaks'),
      cmd('/help', 'show this help'),
      cmd('/report [reason]', 'open a private support ticket'),
    ],
    note: 'Your quest goals (study, workout, business, coding, reading, habits, language, art) come from your onboarding choices — they help us make your daily tasks — and are locked — only staff can change them. Do the quest, post proof photos in {progress}, gain XP. Only a photo in {progress} on consecutive days counts for streak — text messages do not count.\n\n/quest and /profile live in {cmds}. The rest work anywhere.\n\nFor advice, post in {advice}. For study and life problems, post in {help}. Free guides and courses live in {resources}. Links are not allowed in Desire and are removed.\n\nInside a ticket, do not ping staff — support will reach out as fast as they can. Tickets: 10 minute gap, max 3 per day.',
    links: [['Post progress', 'progress'], ['Get help', 'help'], ['Free resources', 'resources']],
  },
  {
    id: 'staff', title: 'Staff', level: 1, emoji: '🛡️',
    intro: 'Staff tools. Each command also needs its matching Discord permission.',
    lines: [
      cmd('/warn give <user> [reason]', 'warn a member, they get a DM'),
      cmd('/warn show <user>', 'warning history'),
      cmd('/warn clear <user>', 'clear all warnings for a member'),
      cmd('/ban ban <user> [reason] [delete-days]', 'ban a member'),
      cmd('/ban unban <user> [reason]', 'unban a user, even if they are not in the server'),
      cmd('/timeout set <user> <duration> [reason]', 'timeout — 10m, 1h, 7d'),
      cmd('/timeout remove <user>', 'remove a timeout'),
    ],
    note: 'Every action logs once to {mod-logs}.',
  },
  {
    id: 'admin', title: 'Admin', level: 2, emoji: '👑',
    intro: 'Admin and owner only.',
    lines: [
      cmd('/xp add|remove|set <user> <amount>', "change a member's XP, rank role + nickname sync"),
      cmd('/xp reset-all confirm:true', 'reset everyone to level 0 / Rank E, roles + nicknames sync'),
      cmd('/quest-change <user>', "change a member's quest goals (their onboarding roles change with it)"),
    ],
    note: 'XP changes sync rank roles and nicknames automatically. Members cannot change their own quest goals — staff do it with /quest-change. /xp and /quest-change live in {cmds}.',
  },
];

export const helpPagesFor = (level = 0) =>
  HELP_PAGES.filter(p => p.level <= Math.max(0, Math.min(2, level | 0)));

export const clampPage = (pages, page) =>
  Math.max(0, Math.min(pages.length - 1, page | 0));

// Render one page: { title, description, footer, page, total, id, links }
// mention(key) -> clickable '<#id>' (da: blue, never plain #name).
// Default (tests/no guild): plain words, never a dead #link.
export function helpPage(level = 0, page = 0, mention = (key) => `the ${key} channel`) {
  const pages = helpPagesFor(level);
  const index = clampPage(pages, page);
  const p = pages[index];
  const sections = [p.intro];
  if (p.overview) {
    sections.push(section('Categories', bullets(pages.slice(1).map((x) =>
      `${x.emoji} **${x.title}**`))));
    sections.push(`Slash commands live in ${mention('cmds')} unless a category says otherwise.`);
  } else {
    sections.push(section(`${p.emoji} Commands`, bullets(p.lines)));
    if (p.note) sections.push(p.note);
  }
  return {
    id: p.id,
    title: `Help — ${p.title}`,
    description: polishedBody(sections).replace(/\{([a-z-]+)\}/g, (_, k) => mention(k)),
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
// (overview map/guide/help, category links) built by the module.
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
