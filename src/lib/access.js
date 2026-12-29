// Central command access + cooldown + mention policy.
//
// One table drives slash visibility checks in tests, handler-side gates in
// index.js, prefix gates, and the audit table. Discord's
// default_member_permissions only controls visibility; canUseCommand() is
// the real gate and runs again for every slash/context/prefix invocation.
//
// Cooldowns are in-memory by design: a restart clears them. That is safe
// here because durable limits (ticket 10 min / 3 per day, partner role
// state, forum lifecycle timers) live in the store/server state, while
// these cooldowns only stop command/mention spam bursts.
export const NO_MENTIONS = Object.freeze({ parse: [] });
export const userMentions = (ids) => ({ parse: [], users: [...new Set(ids.filter(Boolean))] });
export const roleMentions = (ids) => ({ parse: [], roles: [...new Set(ids.filter(Boolean))] });
export const withNoMentions = (payload) => {
  if (!payload || typeof payload !== 'object') return payload;
  return payload.allowedMentions ? payload : { ...payload, allowedMentions: NO_MENTIONS };
};

// Permission bit values as strings, matching Discord's
// default_member_permissions format. Handler checks use the same bits via
// member.permissions.has(BigInt(bit)) / discord.js PermissionFlagsBits.
export const PERM = {
  KickMembers: '2',
  BanMembers: '4',
  Administrator: '8',
  ManageChannels: '16',
  ManageGuild: '32',
  ManageMessages: '8192',
  ModerateMembers: '1099511627776',
};

// tier: member = any guild member; staff = mod/admin role or Administrator
// or guild owner, plus the matching Discord permission below; admin =
// Administrator, admin role, or guild owner.
// cooldown: seconds per user (see cooldownKey for target/group scoping).
// mentions: who the bot may ping as a result; 'none' means parse: [].
const M = (cooldown, mentions = 'none', extra = {}) =>
  ({ tier: 'member', cooldown, mentions, ...extra });
const S = (permission, cooldown, mentions = 'none', extra = {}) =>
  ({ tier: 'staff', permission, cooldown, mentions, ...extra });
const A = (cooldown, mentions = 'none', extra = {}) =>
  ({ tier: 'admin', permission: PERM.Administrator, cooldown, mentions, ...extra });

export const COMMAND_ACCESS = {
  // Member commands.
  ping: M(10),
  help: M(10),
  stats: M(15),
  profile: M(20, 'none', { target: true }),
  leaderboard: M(30),
  streak: M(20, 'none', { target: true, subcommand: true }),
  partner: M(300, 'none', { group: 'partner' }), // toggle: looking/found share it
  supporter: M(20),
  quest: M(10, 'none', { subcommand: true }),
  coins: M(10, 'none', { subcommand: true }),
  guild: M(15, 'none', { subcommand: true }),
  report: M(60, 'ticket owner only; staff see ticket channel', { group: 'report' }),
  translate: M(10, 'none', { group: 'translate' }),
  'Translate to English': M(10, 'none', { group: 'translate' }),
  // Music member controls (paused replies share one cooldown so cycling
  // through all 10 commands cannot spam). 247 is staff below.
  play: M(10, 'none', { group: 'music' }),
  skip: M(10, 'none', { group: 'music' }),
  stop: M(10, 'none', { group: 'music' }),
  queue: M(10, 'none', { group: 'music' }),
  pause: M(10, 'none', { group: 'music' }),
  resume: M(10, 'none', { group: 'music' }),
  volume: M(10, 'none', { group: 'music' }),
  nowplaying: M(10, 'none', { group: 'music' }),
  loop: M(10, 'none', { group: 'music' }),
  shuffle: M(10, 'none', { group: 'music' }),

  // Staff / mod commands. Cooldowns are anti-double-click, keyed by
  // target/channel where urgent work on a different target must not wait.
  purge: S(PERM.ManageMessages, 10, 'none', { channel: true }),
  ban: S(PERM.BanMembers, 5, 'none', { target: true }),
  kick: S(PERM.KickMembers, 5, 'none', { target: true }),
  timeout: S(PERM.ModerateMembers, 5, 'none', { target: true }),
  untimeout: S(PERM.ModerateMembers, 5, 'none', { target: true }),
  warn: S(PERM.ModerateMembers, 5, 'warned user by DM only', { target: true }),
  warnings: S(PERM.ManageMessages, 10, 'none', { target: true, subcommand: true }),
  slowmode: S(PERM.ManageChannels, 5, 'none', { channel: true }),
  lock: S(PERM.ManageChannels, 5, 'none', { channel: true }),
  unlock: S(PERM.ManageChannels, 5, 'none', { channel: true }),
  247: S(PERM.ManageChannels, 30),
  announce: S(PERM.ManageMessages, 30, '@updates role only when ping:updates is chosen'),
  'partner-test': S(PERM.ManageMessages, 60, 'partner post owner; helpers/looking only after owner answers Yes'),
  'support-test': S(PERM.ManageMessages, 60, 'help post owner; helpers only after owner answers Yes'),

  // Admin / owner commands.
  xp: A(5, 'none', { target: true }),
  setlevel: A(5, 'none', { target: true }),
  'welcome-test': A(60, 'tested member once in channel welcome message; DM guide has no mention'),
  'leave-test': A(60, 'tested member by DM only'),
  embed: S(PERM.ManageGuild, 10, 'none'), // Mimu-style builder, staff + Manage Server
  test: S(PERM.ManageGuild, 10, 'none', { subcommand: true }), // /test guided simulation, staff only
};

export const accessFor = (command) => COMMAND_ACCESS[command] || null;

const hasPerm = (member, bit) => {
  if (!member?.permissions?.has || !bit) return false;
  try { return !!member.permissions.has(BigInt(bit)); } catch { return false; }
};

// member: guild member (or null). isOwner/isStaff/hasAdminRole come from
// ctx so role-name resolution stays in one place. A matching Discord
// permission alone is NOT enough for staff commands: the member must also
// be staff (mod/admin role, Administrator, or owner). That closes the old
// prefix hole where the mod role alone could ban / lock / slowmode even
// though the role does not carry BanMembers / ManageChannels.
export function canUseCommand(command, member, { isOwner, isStaff, hasAdminRole } = {}) {
  const access = accessFor(command);
  if (!access || !member) return false;
  if (access.tier === 'member') return true;
  const owner = !!isOwner?.(member);
  const administrator = hasPerm(member, PERM.Administrator);
  if (access.tier === 'admin')
    return owner || administrator || !!hasAdminRole?.(member);
  // staff
  if (owner || administrator || hasAdminRole?.(member)) return true;
  return !!isStaff?.(member) && hasPerm(member, access.permission);
}

export function denialText(command) {
  const access = accessFor(command);
  if (access?.tier === 'admin') return 'Admin only. Members cannot use this command.';
  if (access?.tier === 'staff') return 'Staff only. Members cannot use this command.';
  return 'You cannot use this command here.';
}

// Cooldown key: user + group/command (+ subcommand, target, channel as
// the table says). Partner looking/found and all music commands share a
// group key so alternating commands cannot dodge the cooldown.
export function cooldownKey(command, { userId, targetId, channelId, subcommand } = {}) {
  const access = accessFor(command) || {};
  const parts = [access.group || command, userId || 'unknown'];
  if (access.subcommand && subcommand) parts.push(subcommand);
  if (access.target && targetId) parts.push(`u:${targetId}`);
  if (access.channel && channelId) parts.push(`c:${channelId}`);
  return parts.join(':');
}

export class Cooldowns {
  constructor({ maxEntries = 10_000 } = {}) {
    this.map = new Map(); // key -> expiresAt ms
    this.maxEntries = maxEntries;
    this.lastPrune = 0;
  }
  // Returns 0 when allowed (and consumes the cooldown), otherwise the
  // remaining wait in whole seconds (rounded up).
  check(key, seconds, now = Date.now()) {
    if (!key || !seconds) return 0;
    const expires = this.map.get(key) || 0;
    if (expires > now) return Math.ceil((expires - now) / 1000);
    this.map.set(key, now + seconds * 1000);
    this.prune(now);
    return 0;
  }
  peek(key, now = Date.now()) {
    const expires = this.map.get(key) || 0;
    return expires > now ? Math.ceil((expires - now) / 1000) : 0;
  }
  prune(now = Date.now()) {
    // Bounded cleanup: sweep at most once a minute, and hard-cap size by
    // dropping oldest entries (Map keeps insertion order).
    if (now - this.lastPrune < 60_000 && this.map.size <= this.maxEntries) return;
    this.lastPrune = now;
    for (const [key, expires] of this.map)
      if (expires <= now) this.map.delete(key);
    while (this.map.size > this.maxEntries)
      this.map.delete(this.map.keys().next().value);
  }
  get size() { return this.map.size; }
}

export const formatWait = (seconds) => {
  if (seconds < 60) return `${seconds} second${seconds === 1 ? '' : 's'}`;
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} minute${minutes === 1 ? '' : 's'}`;
};
export const cooldownText = (command, seconds) =>
  `Slow down. \`/${command}\` is on cooldown, try again in ${formatWait(seconds)}.`;
