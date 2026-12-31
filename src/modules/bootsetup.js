import { Events } from 'discord.js';
import { ROLES, normalizeName } from '../lib/structure.js';
import { syncMemberRole } from '../lib/autorole.js';
import { logger } from '../lib/logger.js';
import { rankForLevel, nicknameWithRank } from '../lib/game.js';
import { levelFromXp } from '../lib/xp.js';

// Light setup-on-boot (da, 2026-12-31): the bot NEVER creates roles
// or channels. Roles are da-managed by hand in Discord settings;
// boot only reports expected roles that are missing (bot-logs +
// console) and skips grants for them gracefully. It never creates,
// deletes, moves, renames or modifies channels, categories, roles,
// permissions, topics or slowmodes. Rank nicknames and the auto
// member role (existing role only) still sync, as catch-up does.
async function setupGuild(guild, ctx) {
  const done = [], errors = [];
  let bootMembers = null;
  const step = async (label, fn) => { try { await fn(); } catch (e) { errors.push(`${label}: ${e.message}`); } };
  // Always fetch roles/channels once so the missing-role report
  // and nickname/member sync see the real server state.
  await guild.roles.fetch().catch(() => {});
  await guild.channels.fetch().catch(() => {});
  const byName = (name) => guild.channels.cache.find(c => normalizeName(c.name) === name);

  // 1. Roles: report missing expected roles, create NOTHING.
  // Grants that need a missing role are skipped by their callers
  // (autorole/rank sync already tolerate a missing role).
  const missingRoles = ROLES.filter(name =>
    !guild.roles.cache.find(r => r.name.toLowerCase() === name));
  if (missingRoles.length) {
    const msg = `missing role(s), not created: ${missingRoles.map(n => '@' + n).join(', ')} — create them by hand in Server Settings > Roles if needed`;
    errors.push(msg);
    logger.error('setup', msg);
  }

  // 2. Rank nicknames: "Name [E Rank]" for every non-owner human.
  // Owner nickname cannot be changed by any bot — Discord limit.
  await step('rank nicknames', async () => {
    const members = guild.members.cache.size > 1 ? guild.members.cache
      : await guild.members.fetch().catch(() => guild.members.cache);
    bootMembers = members;
    let fixed = 0;
    for (const m of members.values()) {
      if (m.user.bot || m.id === guild.ownerId) continue;
      const rank = rankForLevel(levelFromXp(ctx.getDb().users[m.id]?.xp || 0));
      const want = nicknameWithRank(m.displayName, rank);
      if (m.nickname !== want) {
        const ok = await m.setNickname(want, 'rank in name').then(() => true).catch(() => false);
        if (ok) fixed++;
      }
    }
    if (fixed) done.push(`rank nickname set for ${fixed} member(s)`);
  });

  // 3. Auto member role: existing humans missing @member get it now
  // (joined before the bot, or while it was offline). Bots excluded.
  await step('auto member sync', async () => {
    if (!ctx.roleOf(guild, 'member')) return; // missing already reported above
    const members = bootMembers || guild.members.cache; // reuse: no second fetch, no rate limit
    const res = await syncMemberRole(members.values(), ctx.roleOf);
    if (res.granted) done.push(`@member granted to ${res.granted} existing member${res.granted === 1 ? '' : 's'}`);
    for (const e of res.errors.slice(0, 5)) errors.push(`auto member ${e}`);
  });

  logger.success('setup', `${guild.name}: ${done.length} change${done.length === 1 ? '' : 's'}`, done, errors);
  const logs = byName('bot-logs');
  if (logs?.isTextBased()) await logs.send({ allowedMentions: { parse: [] }, embeds: [ctx.embed('bot setup',
    `${ctx.SEP}\n\n» **Setup:** complete\n\n` +
    `» **Changes:** ${done.length ? done.join(' · ') : 'none, already set'}` +
    (errors.length ? `\n\n» **Errors:** ${errors.join(' · ')}` : '') +
    `\n\n${ctx.SEP}`)] }).catch(() => {});
  return { done, errors };
}

export default {
  name: 'bootsetup',
  register(ctx) {
    const run = (guild) => setupGuild(guild, ctx).catch(e => logger.error('setup-on-boot', 'setup-on-boot', e.message));
    ctx.client.once(Events.ClientReady, async (c) => {
      const g = c.guilds.cache.get(ctx.config.guildId);
      if (g) await run(g);
    });
    ctx.client.on(Events.GuildCreate, (g) => { if (g.id === ctx.config.guildId) run(g); });
  },
};
