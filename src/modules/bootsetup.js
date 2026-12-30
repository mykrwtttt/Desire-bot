import { Events, ChannelType, PermissionFlagsBits as P, SystemChannelFlagsBitField } from 'discord.js';
import { ROLES, normalizeName } from '../lib/structure.js';
import { syncMemberRole } from '../lib/autorole.js';
import { logger } from '../lib/logger.js';
import { rankForLevel, nicknameWithRank } from '../lib/game.js';
import { levelFromXp } from '../lib/xp.js';

// Setup-on-boot: the Desire bot ALONE sets the whole server up.
// Finds channels/roles by name, creates missing categories (《 name 》),
// channels, roles; fixes topics, permissions, slowmodes, forum
// tags/guidelines, order. Idempotent. Only deletion: exact obsolete
// staff #logs/#report after rerouting — #storage/kept logs stay.
// Needs bot permissions: Manage Channels, Manage Roles, Manage Messages.
const FLAG = {
  view: P.ViewChannel, history: P.ReadMessageHistory, reactions: P.AddReactions,
  externalEmoji: P.UseExternalEmojis, send: P.SendMessages,
  threads: P.CreatePublicThreads, threadSend: P.SendMessagesInThreads,
  attach: P.AttachFiles, embed: P.EmbedLinks, appCommands: P.UseApplicationCommands,
  connect: P.Connect, speak: P.Speak, soundboard: P.UseSoundboard, stream: P.Stream,
};

async function setupGuild(guild, ctx) {
  const done = [], errors = [];
  let bootMembers = null;
  const step = async (label, fn) => { try { await fn(); } catch (e) { errors.push(`${label}: ${e.message}`); } };
  // Gateway cache is normally populated; only fetch when it is empty.
  // Always fetch roles/channels once: a half-empty cache made existing
  // rank roles look missing, so boot created duplicates every time.
  await guild.roles.fetch().catch(() => {});
  await guild.channels.fetch().catch(() => {});
  const everyone = guild.roles.everyone;
  const byName = (name) => guild.channels.cache.find(c => normalizeName(c.name) === name);

  // 1. Roles (create missing, never reorder/delete). Level reward roles
  // carry real perks like before; mod carries moderation perms (manual
  // staff role, never auto-granted by XP). Existing roles only ever
  // gain missing perms — nothing is stripped.
  const ROLE_PERMS = {
    // E Rankers can send GIFs/images/embeds (da, 2026-12-30).
    'rank E': [P.AttachFiles, P.EmbedLinks, P.UseExternalEmojis,
      P.AddReactions],
    mod: [P.ManageMessages, P.ModerateMembers, P.KickMembers,
      P.ManageThreads, P.MuteMembers, P.MoveMembers, P.ViewAuditLog],
  };
  const roles = {};
  for (const name of ROLES) {
    roles[name] = guild.roles.cache.find(r => r.name.toLowerCase() === name);
    if (!roles[name]) await step(`role ${name}`, async () => {
      roles[name] = await guild.roles.create({
        name, permissions: ROLE_PERMS[name] || [],
        mentionable: name === 'bump', hoist: name.startsWith('rank '),
        reason: 'Desire bot setup-on-boot',
      });
      done.push(`role @${name} created`);
    });
    if (roles[name] && ROLE_PERMS[name]) await step(`role perms ${name}`, async () => {
      const missing = ROLE_PERMS[name].filter(p => !roles[name].permissions.has(p));
      if (missing.length) {
        await roles[name].setPermissions(
          roles[name].permissions.add(missing), 'Desire bot: level/mod role perks');
        done.push(`role @${name} perms set`);
      }
    });
  }

  // 1a0. Rank roles only (da, 2026-12-30): delete lvl roles and
  // duplicate rank roles (setup once created ~28 copies of each).
  // Keep, per rank, the copy with most members; display rank roles
  // separately in the member list (hoist on).
  await step('rank role cleanup', async () => {
    const botTop = guild.members.me?.roles?.highest?.position ?? 0;
    const deletable = (r) => !r.managed && r.position < botTop &&
      r.id !== guild.id;
    let removed = 0;
    for (const r of [...guild.roles.cache.values()]) {
      const n = r.name.toLowerCase().trim();
      if (['lvl 5', 'lvl 10', 'lvl5', 'lvl10', 'rank e+', 'rank d+',
        'rank c+', 'rank b+', 'rank a+', 'rank sss', 'rank monarch']
        .includes(n) && deletable(r)) {
        if (await r.delete('Desire: rank roles only').then(() => true)
          .catch(() => false)) removed++;
      }
    }
    for (const rank of ['E', 'D', 'C', 'B', 'A', 'S', 'SS']) {
      const copies = [...guild.roles.cache.values()]
        .filter(r => r.name.toLowerCase() === `rank ${rank.toLowerCase()}`)
        .sort((a, b) => (b.members?.size || 0) - (a.members?.size || 0) ||
          b.position - a.position);
      const [keep, ...dupes] = copies;
      for (const r of dupes)
        if (deletable(r) && await r.delete('Desire: duplicate rank role')
          .then(() => true).catch(() => false)) removed++;
      if (keep && !keep.hoist && deletable(keep))
        await keep.setHoist(true, 'Desire: rank shown separately')
          .catch(() => {});
    }
    if (removed) done.push(`${removed} lvl/duplicate rank role(s) removed`);
  });

  // 1a. Nickname = rank, bot-only: members cannot change their own
  // nickname (da), so [E Rank] name stays true. Strip ChangeNickname
  // from @everyone and every non-staff role; bot keeps Manage Nicknames
  // via its own role. Staff roles keep it for moderation.
  await step('nickname bot-only', async () => {
    const botTop = guild.members.me?.roles?.highest?.position ?? 0;
    for (const role of guild.roles.cache.values()) {
      if (['mod', 'admin', 'owner'].includes(role.name.toLowerCase())) continue;
      // Managed roles and roles above the bot cannot be edited — skip
      // them silently instead of logging Missing Permissions every boot.
      if (role.managed || role.position >= botTop) continue;
      if (role.permissions.has(P.ChangeNickname)) {
        const ok = await role.setPermissions(role.permissions.remove(P.ChangeNickname),
          'Desire bot: nickname is rank, bot-only').then(() => true).catch(() => false);
        if (ok) done.push(`@${role.name} nickname permission removed`);
      }
    }
  });

  // 1a2. Bot role as high as Discord allows (just under owner), then
  // force every non-owner nickname to "Name [E Rank]" format (da).
  // Owner nickname cannot be changed by any bot — Discord limit.
  await step('bot role top + rank nicknames', async () => {
    const me = guild.members.me;
    const botRole = me?.roles?.botRole || me?.roles?.highest;
    if (botRole && botRole.position < guild.roles.cache.size - 1)
      await botRole.setPosition(guild.roles.cache.size - 1,
        { reason: 'Desire bot: bot role top for rank nicknames' }).catch(() => {});
    const members = guild.members.cache.size > 1 ? guild.members.cache
      : await guild.members.fetch().catch(() => guild.members.cache);
    bootMembers = members;
    let fixed = 0;
    for (const m of members.values()) {
      if (m.user.bot || m.id === guild.ownerId) continue;
      const rank = rankForLevel(levelFromXp(ctx.getDb().users[m.id]?.xp || 0));
      const prestige = Number(ctx.getDb().users[m.id]?.game?.card?.prestige) || 0;
      const want = nicknameWithRank(m.displayName, rank, prestige);
      if (m.nickname !== want) {
        const ok = await m.setNickname(want, 'rank in name').then(() => true).catch(() => false);
        if (ok) fixed++;
      }
    }
    if (fixed) done.push(`rank nickname set for ${fixed} member(s)`);
  });

  // 1b. Auto member role: existing humans missing @member get it now
  // (joined before the bot, or while it was offline). Bots excluded.
  await step('auto member sync', async () => {
    const members = bootMembers || guild.members.cache; // reuse: no second fetch, no rate limit
    const res = await syncMemberRole(members.values(), ctx.roleOf);
    if (res.granted) done.push(`@member granted to ${res.granted} existing member${res.granted === 1 ? '' : 's'}`);
    for (const e of res.errors.slice(0, 5)) errors.push(`auto member ${e}`);
  });

  // 2. Channels: bot NEVER creates, deletes, moves or renames channels
  // (da urgent 2026-12-29). Channels are da's to manage by hand.
  // ONE exception (da, 2026-12-30): create ﹒guild if missing, in
  // ~social right after ﹒cmds, read-only for members (invite cards
  // only). Existing channels are never reordered/recreated.
  await step('guild channel', async () => {
    if (byName('guild')) return;
    const social = guild.channels.cache.find(c =>
      c.type === ChannelType.GuildCategory &&
      normalizeName(c.name).includes('social'));
    const cmds = byName('cmds');
    const ch = await guild.channels.create({
      name: '﹒guild', type: ChannelType.GuildText,
      topic: 'Guild invites land here. Make a group with friends and level up together. /guild create, /guild join in #cmds.',
      parent: social?.id || cmds?.parentId || undefined,
      permissionOverwrites: [{ id: everyone.id,
        allow: [P.ViewChannel, P.ReadMessageHistory, P.AddReactions,
          P.UseExternalEmojis],
        deny: [P.SendMessages, P.CreatePublicThreads,
          P.SendMessagesInThreads, P.UseApplicationCommands] }],
      reason: 'Desire bot: guild invite channel (da)',
    });
    if (cmds) await ch.setPosition(cmds.position + 1,
      { relative: false, reason: 'Desire bot: guild after cmds' })
      .catch(() => {});
    done.push('﹒guild channel created');
  });
  await step('suppress system welcome', async () => {
    const flags = new SystemChannelFlagsBitField(guild.systemChannelFlags.bitfield)
      .add(SystemChannelFlagsBitField.Flags.SuppressJoinNotifications);
    if (flags.bitfield !== guild.systemChannelFlags.bitfield) {
      await guild.edit({ systemChannelFlags: flags, reason: 'Desire bot: single welcome message' });
      done.push('system welcome suppressed');
    }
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
