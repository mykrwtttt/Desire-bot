// Paginated /help — pure page/state helpers (no discord.js).
// Visibility tiers: 0 member, 1 staff, 2 admin. Staff/admin pages are
// never included in a member's page list, overview included.
import { SEP, bullets, polishedBody } from './ui.js';

export const HELP_TTL_MS = 15 * 60_000;

const cmd = (name, use) => `**\`${name}\`** — ${use}`;

// Page definitions. `tier` is the minimum visibility tier.
// Exactly the 11 commands: 6 member, 3 staff, 2 admin.
export const HELP_PAGES = [
  {
    id: 'overview', title: 'Overview', tier: 0, emoji: '🧭',
    overview: true,
  },
  {
    id: 'member', title: 'Member', tier: 0, emoji: '⭐',
    lines: [
      cmd('/quest', "today's quest list, built from the goals you chose in onboarding. Pick your timezone once with the timezone option and quests, streaks and reminders follow your time. Do each task, then post one proof photo for each photo task in ﹒progress — if the photo matches the task, it ticks and you get XP. Help and focus tasks tick by themselves. Finish every task for the bonus"),
      cmd('/profile [user]', 'hunter card: rank, XP, streak'),
      cmd('/leaderboard', 'top members by XP'),
      cmd('/streak show [user]', 'your progress streak'),
      cmd('/streak leaderboard', 'top progress streaks'),
      cmd('/help', 'show this help'),
      cmd('/report [reason]', 'open a private support ticket'),
    ],
  },
  {
    id: 'staff', title: 'Staff', tier: 1, emoji: '🛡️',
    lines: [
      cmd('/warn give <user> [reason]', 'warn a member, they get a DM'),
      cmd('/warn show <user>', 'warning history'),
      cmd('/warn clear <user>', 'clear all warnings for a member'),
      cmd('/ban ban <user> [reason] [delete-days]', 'ban a member'),
      cmd('/ban unban <user> [reason]', 'unban a user, even if they are not in the server'),
      cmd('/timeout set <user> <duration> [reason]', 'timeout — 10m, 1h, 7d'),
      cmd('/timeout remove <user>', 'remove a timeout'),
    ],
  },
  {
    id: 'admin', title: 'Admin', tier: 2, emoji: '👑',
    lines: [
      cmd('/xp add|remove|set <user> <amount>', "change a member's XP, rank role + nickname sync"),
      cmd('/xp reset-all confirm:true', 'reset everyone to 0 XP / Rank E, roles + nicknames sync'),
      cmd('/quest-change <user>', "change a member's quest goals (their onboarding roles change with it)"),
    ],
  },
];

export const helpPagesFor = (tier = 0) =>
  HELP_PAGES.filter(p => p.tier <= Math.max(0, Math.min(2, tier | 0)));

export const clampPage = (pages, page) =>
  Math.max(0, Math.min(pages.length - 1, page | 0));

// Render one page: { title, description, footer, page, total, id, links }
// mention(key) -> clickable '<#id>' (da: blue, never plain #name).
// Default (tests/no guild): plain words, never a dead #link.
export function helpPage(tier = 0, page = 0, mention = (key) => `the ${key} channel`) {
  const pages = helpPagesFor(tier);
  const index = clampPage(pages, page);
  const p = pages[index];
  // da 2026-12-31: overview = HELP card + category selector
  // only, no explanation text. Category = command list only.
  const sections = p.overview ? [] : [bullets(p.lines)];
  return {
    id: p.id,
    title: `Help — ${p.title}`,
    description: p.overview ? '' : polishedBody(sections),
    footer: `${index + 1} of ${pages.length} • Desire`,
    page: index,
    total: pages.length,
    links: p.links || [],
    overview: !!p.overview,
  };
}

// --- Pagination state, encoded in the customId so it survives restarts.
// help:v1:<ownerId>:<tier>:<page>:<issuedAtBase36>:<action>
// action: prev | next | home | select (select carries target in values)
export const helpCustomId = ({ ownerId, tier = 0, page = 0, issuedAt = Date.now(), action }) =>
  `help:v1:${ownerId}:${tier}:${page}:${issuedAt.toString(36)}:${action}`;

export function parseHelpCustomId(customId) {
  const m = String(customId || '').match(/^help:v1:(\d+):([0-2]):(\d+):([0-9a-z]+):(prev|next|home|select)$/);
  if (!m) return null;
  return {
    ownerId: m[1], tier: Number(m[2]), page: Number(m[3]),
    issuedAt: parseInt(m[4], 36), action: m[5],
  };
}


// Resolve a button/select press to the next page, or a clean error.
// currentTier is recomputed live so a demoted member can never keep
// browsing staff pages from an old message.
export function resolveHelpPress(state, { userId, currentTier = 0, selectValue = null, now = Date.now() } = {}) {
  if (!state) return { error: 'expired' };
  if (state.ownerId !== String(userId)) return { error: 'not-yours' };
  if (!state.issuedAt || now - state.issuedAt > HELP_TTL_MS) return { error: 'expired' };
  const pages = helpPagesFor(currentTier);
  let page = clampPage(pages, state.page);
  if (state.action === 'prev') page = clampPage(pages, page - 1);
  else if (state.action === 'next') page = clampPage(pages, page + 1);
  else if (state.action === 'home') page = 0;
  else if (state.action === 'select') {
    const target = pages.findIndex(p => p.id === selectValue);
    if (target < 0) return { error: 'expired' };
    page = target;
  }
  return { page, tier: currentTier, issuedAt: state.issuedAt };
}

// Button/select specs for one page. quickSpecs are extra row specs
// (overview map/guide/help, category links) built by the module.
export function helpComponents({ ownerId, tier = 0, page = 0, issuedAt = Date.now(), quickSpecs = [] }) {
  const pages = helpPagesFor(tier);
  const index = clampPage(pages, page);
  const id = (action) => helpCustomId({ ownerId, tier, page: index, issuedAt, action });
  return [[{
    kind: 'select',
    customId: id('select'),
    placeholder: 'Choose a category',
    options: pages.map((p, i) => ({
      label: p.title, value: p.id,
      description: `${p.title} commands`,
      default: i === index,
    })),
  }]];
}

export { SEP };
