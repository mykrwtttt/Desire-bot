import { Events, PermissionFlagsBits as P } from 'discord.js';
import { ROLES, normalizeName } from '../lib/structure.js';
import { syncMemberRole } from '../lib/autorole.js';
import { logger } from '../lib/logger.js';
import { rankForLevel, nicknameWithRank } from '../lib/game.js';
import { levelFromXp } from '../lib/xp.js';

// Light setup-on-boot (da, 2026-12-31): only create what is missing.
// Boot creates missing roles (with their starting permissions) and
// nothing else structural — it never creates, deletes, moves, renames
// or modifies existing channels, categories, roles, permissions,
// topics or slowmodes, and never recreates removed channels (guild,
// message-logs, voice-logs, transcripts). Live channel deletions are
// done by hand in Discord settings. Rank nicknames and the auto
// member role still sync, as catch-up does.
async function setupGuild(guild, ctx) {
  const done = [], errors = [];
  let bootMembers = null;
  const step = async (label, fn) => { try { await fn(); } catch (e) { errors.push(`${label}: ${e.message}`); } };
  // Always fetch roles/channels once: a half-empty cache made existing
  // rank roles look missing, so boot created duplicates every time.
  await guild.roles.fetch().catch(() => {});
  await guild.channels.fetch().catch(() => {});
  const byName = (name) => guild.channels.cache.find(c => normalizeName(c.name) === name);

  // 1. Roles: create missing ones only. Existing roles are never
  // modified, reordered or deleted. New rank roles display separately
  // (hoist) and E Rank starts with GIF/image/embed perms (da);
  // a new mod role starts with moderation perms.
  const ROLE_PERMS = {
    'rank E': [P.AttachFiles, P.EmbedLinks, P.UseExternalEmojis,
      P.AddReactions],
    mod: [P.ManageMessages, P.ModerateMembers, P.KickMembers,
      P.ManageThreads, P.MuteMembers, P.MoveMembers, P.ViewAuditLog],
  };
  for (const name of ROLES) {
    if (guild.roles.cache.find(r => r.name.toLowerCase() === name)) continue;
    await step(`role ${name}`, async () => {
      await guild.roles.create({
        name, permissions: ROLE_PERMS[name] || [],
        mentionable: name === 'bump', hoist: name.startsWith('rank '),
        reason: 'Desire bot setup-on-boot',
      });
      done.push(`role @${name} created`);
    });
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
