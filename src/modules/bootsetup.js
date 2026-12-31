import { Events } from 'discord.js';
import { ROLES, normalizeName } from '../lib/structure.js';
import { syncAllRankRoles } from '../lib/autorole.js';
import { logger } from '../lib/logger.js';
import { getBootCache, structureFingerprint, ensureMembers,
  markBootStepDone, hashValue } from '../lib/bootCache.js';

// Light setup-on-boot (da, 2026-12-31): the bot NEVER creates roles
// or channels. Roles are da-managed by hand in Discord settings;
// boot only reports expected roles that are missing (bot-logs +
// console) and skips grants for them gracefully. It never creates,
// deletes, moves, renames or modifies channels, categories, roles,
// permissions, topics or slowmodes. Rank roles + nicknames
// still sync for EVERY human, as catch-up does: rank role is
// the base role now (no member role), exactly one per member.
// Case-insensitive both sides: ROLES has 'rank E'..'rank SS' with a
// capital letter, so lowercasing only the live role name made every
// rank role look missing at boot (false report, 2026-12-31).
export function missingRoleNames(roleNames, expected = ROLES) {
  const have = new Set([...roleNames].map(n => String(n).toLowerCase()));
  return expected.filter(name => !have.has(name.toLowerCase()));
}

export async function setupGuild(guild, ctx) {
  const done = [], errors = [];
  const step = async (label, fn) => { try { await fn(); } catch (e) { errors.push(`${label}: ${e.message}`); } };
  // Saved-state fast path: fingerprint the live channels/roles
  // from the gateway cache and compare with last boot. Identical
  // (nothing deleted/renamed/re-permissioned while offline) = the
  // cache already IS the real server state, so the two REST
  // fetches are skipped. Any difference or doubt = fetch both,
  // exactly like before. The missing-role report and the rank
  // comparison below still run every boot either way.
  const cache = getBootCache(ctx.getDb());
  let fingerprint = structureFingerprint(guild);
  if (fingerprint && cache.structureFingerprint === fingerprint) {
    logger.info('setup', 'Server structure unchanged, saved setup used.');
    logger.savedDataUsed();
  } else {
    await guild.roles.fetch().catch(() => {});
    await guild.channels.fetch().catch(() => {});
    fingerprint = structureFingerprint(guild);
    if (fingerprint) { cache.structureFingerprint = fingerprint; ctx.save(); }
  }
  const byName = (name) => guild.channels.cache.find(c => normalizeName(c.name) === name);

  // 1. Roles: report missing expected roles, create NOTHING.
  // Grants that need a missing role are skipped by their callers
  // (autorole/rank sync already tolerate a missing role).
  const missingRoles = missingRoleNames(
    [...guild.roles.cache.values()].map(r => r.name));
  if (missingRoles.length) {
    const msg = `missing role(s), not created: ${missingRoles.map(n => '@' + n).join(', ')} — create them by hand in Server Settings > Roles if needed`;
    errors.push(msg);
    logger.error('setup', msg);
  }

  // 2. Rank role + nickname for EVERY human: exactly one rank
  // role, the one their XP earns (E at 0 XP), wrong/duplicate
  // rank roles removed, "Name [E Rank]" nickname synced. This
  // is what fixes "[E Rank] in name but no rank role" — before,
  // boot synced only the nickname and the role waited for an
  // XP event that might never come. Owner nickname cannot be
  // changed by any bot — Discord limit, expected/silent.
  await step('rank role sync', async () => {
    // Gateway cache when it provably holds everyone; fetch only
    // when it is short or the member count is unknown. The rank
    // comparison itself runs for every human every boot, so XP
    // going down (or a role changed by hand) still updates.
    const members = await ensureMembers(guild);
    const res = await syncAllRankRoles(members.values(),
      (m) => ctx.getDb().users[m.id]?.xp || 0);
    markBootStepDone('rankSync');
    if (res.fixed) done.push(`rank role synced for ${res.fixed} member(s)`);
    for (const e of res.errors.slice(0, 5)) errors.push(`rank sync ${e}`);
  });

  logger.success('setup', `${guild.name}: ${done.length} change${done.length === 1 ? '' : 's'}`, done, errors);
  // The bot-logs setup embed is only re-posted when something
  // actually changed (structure, fixes or errors) since the last
  // one — an identical "none, already set" every restart is noise.
  const logKey = hashValue({ fingerprint, errors });
  const logs = byName('bot-logs');
  if (logs?.isTextBased() && (cache.setupLogKey !== logKey || done.length)) {
    const sent = await logs.send({ allowedMentions: { parse: [] }, embeds: [ctx.embed('bot setup',
      `${ctx.SEP}\n\n» **Setup:** complete\n\n` +
      `» **Changes:** ${done.length ? done.join(' · ') : 'none, already set'}` +
      (errors.length ? `\n\n» **Errors:** ${errors.join(' · ')}` : '') +
      `\n\n${ctx.SEP}`)] }).then(() => true).catch(() => false);
    if (sent) { cache.setupLogKey = logKey; ctx.save(); }
  }
  logger.startupStep('setup', errors.length === 0);
  return { done, errors };
}

export default {
  name: 'bootsetup',
  register(ctx) {
    const run = (guild) => setupGuild(guild, ctx).catch(e => {
      logger.error('setup-on-boot', 'setup-on-boot', e.message);
      logger.startupStep('setup', false);
    });
    ctx.client.once(Events.ClientReady, async (c) => {
      const g = c.guilds.cache.get(ctx.config.guildId);
      if (g) await run(g);
      else logger.startupStep('setup', false);
    });
    ctx.client.on(Events.GuildCreate, (g) => { if (g.id === ctx.config.guildId) run(g); });
  },
};
