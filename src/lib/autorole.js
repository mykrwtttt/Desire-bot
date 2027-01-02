// Rank role is the base role (da, 2026-12-31): there is NO
// member role anymore. A new human gets @rank E (their starting
// rank at 0 XP) plus @updates on join, and boot/catch-up sync
// EVERY human to exactly one rank role — the one their XP earns —
// removing wrong/duplicate rank roles. Bots never get one.
// Failures are reported, never silent. Roles are never created.
import { RANKS, rankForXp, rankRoleName, nicknameWithRank } from './rank.js';
import { logger } from './logger.js';

export const AUTO_JOIN_ROLES = ['rank-e', 'updates'];

export async function grantAutoRoles(member, roleOf, keys = AUTO_JOIN_ROLES) {
  const added = [], errors = [];
  if (!member || member.user?.bot || member.pending) return { added, errors };
  for (const key of keys) {
    const role = roleOf(member.guild, key);
    if (!role) { errors.push(`${key}: role not found`); continue; }
    if (member.roles.cache.has(role.id)) continue;
    try {
      await member.roles.add(role, 'Desire auto rank role');
      added.push(role.name);
    } catch (e) { errors.push(`${key}: ${e.message}`); }
  }
  return { added, errors };
}

const RANK_ROLE_NAMES = new Set(RANKS.map(([, r]) => rankRoleName(r).toLowerCase()));

// Exactly one rank role, matching XP: add the earned rank if
// missing, remove every other rank role (wrong rank AND duplicate
// copies of the right one — duplicates are how a member ended up
// with "[E Rank]" in the nickname but no visible rank role).
// Nickname "[E Rank]" syncs too; the owner's nickname cannot be
// changed by a bot, that failure is expected/silent.
// Returns { rank, added, removed, changed, errors } — added is
// the rank letter only when the earned role was newly granted.
export async function syncRankRoleFor(member, xp) {
  const out = { rank: null, added: null, removed: 0, changed: false, errors: [] };
  if (!member || member.user?.bot) return out;
  const rank = rankForXp(xp || 0);
  out.rank = rank;
  const want = rankRoleName(rank).toLowerCase();
  const rankRoles = [...member.guild.roles.cache.values()]
    .filter(r => RANK_ROLE_NAMES.has(r.name.toLowerCase()));
  let keptWant = false;
  for (const role of rankRoles) {
    const has = member.roles.cache.has(role.id);
    const isWant = role.name.toLowerCase() === want;
    try {
      if (isWant && has && !keptWant) { keptWant = true; continue; }
      if (isWant && !has && !keptWant) {
        await member.roles.add(role, 'rank sync');
        keptWant = true; out.added = rank; out.changed = true;
        continue;
      }
      if (has) {
        await member.roles.remove(role, 'rank sync');
        out.removed++; out.changed = true;
      }
    } catch (e) {
      out.errors.push(`${role.name}: ${e.message}`);
      logger.error('rank-sync', member.id, e.message);
    }
  }
  if (!keptWant && !rankRoles.some(r => r.name.toLowerCase() === want))
    out.errors.push(`${rankRoleName(rank)}: role not found`);
  try {
    const wantNick = nicknameWithRank(member.displayName, rank);
    if (member.nickname !== wantNick && member.id !== member.guild.ownerId) {
      await member.setNickname(wantNick, 'rank in name');
      out.changed = true;
    }
  } catch {}
  return out;
}

// members: iterable of GuildMember; xpOf(member) -> stored XP.
// Runs on boot and in offline catch-up so nobody sits with a rank
// nickname but no rank role (or two rank roles) between XP events.
export async function syncAllRankRoles(members, xpOf) {
  let checked = 0, fixed = 0;
  const errors = [];
  for (const member of members) {
    if (!member || member.user?.bot) continue;
    checked++;
    const res = await syncRankRoleFor(member, xpOf(member));
    if (res.changed) fixed++;
    for (const e of res.errors)
      errors.push(`${member.user?.tag || member.id}: ${e}`);
  }
  return { checked, fixed, errors };
}

// Exactly one rank role matching stored XP + "[E Rank]" nickname.
// Returns the newly added rank letter, or null.
export async function syncRankRole(member, ctx) {
  if (!member) return null;
  const res = await syncRankRoleFor(member,
    ctx.getDb().users[member.id]?.xp || 0);
  return res.added;
}
