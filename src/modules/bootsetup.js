import { Events, ChannelType, PermissionFlagsBits as P, SystemChannelFlagsBitField } from 'discord.js';
import { STRUCTURE, ROLES, styledCategory, normalizeName, isRemovedDailyChannel } from '../lib/structure.js';
import { syncMemberRole } from '../lib/autorole.js';
import { isTicketChannel } from '../lib/stateless.js';
import { isObsoleteStaffChannel } from '../lib/logs.js';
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
const TYPE = { text: ChannelType.GuildText, forum: ChannelType.GuildForum, voice: ChannelType.GuildVoice };
const permObj = (perms) => Object.fromEntries(
  Object.entries(perms).filter(([k]) => FLAG[k]).map(([k, v]) => [FLAG[k], v]));

async function setupGuild(guild, ctx) {
  const done = [], errors = [];
  const step = async (label, fn) => { try { await fn(); } catch (e) { errors.push(`${label}: ${e.message}`); } };
  // Gateway cache is normally populated; only fetch when it is empty.
  if (!guild.channels.cache.size) await guild.channels.fetch().catch(() => {});
  if (!guild.roles.cache.size) await guild.roles.fetch().catch(() => {});
  const everyone = guild.roles.everyone;
  const byName = (name) => guild.channels.cache.find(c => normalizeName(c.name) === name);

  // 1. Roles (create missing, never reorder/delete). Level reward roles
  // carry real perks like before; mod carries moderation perms (manual
  // staff role, never auto-granted by XP). Existing roles only ever
  // gain missing perms — nothing is stripped.
  const ROLE_PERMS = {
    'lvl 5': [P.UseExternalEmojis, P.UseExternalStickers, P.AttachFiles,
      P.EmbedLinks, P.CreatePublicThreads, P.SendMessagesInThreads,
      P.AddReactions, P.Stream, P.UseSoundboard, P.UseExternalSounds],
    'lvl 10': [P.UseExternalEmojis, P.UseExternalStickers, P.AttachFiles,
      P.EmbedLinks, P.CreatePublicThreads, P.CreatePrivateThreads,
      P.SendMessagesInThreads, P.AddReactions, P.Stream, P.UseSoundboard,
      P.UseExternalSounds, P.PrioritySpeaker],
    mod: [P.ManageMessages, P.ModerateMembers, P.KickMembers,
      P.ManageThreads, P.MuteMembers, P.MoveMembers, P.ViewAuditLog],
  };
  const roles = {};
  for (const name of ROLES) {
    roles[name] = guild.roles.cache.find(r => r.name.toLowerCase() === name);
    if (!roles[name]) await step(`role ${name}`, async () => {
      roles[name] = await guild.roles.create({
        name, permissions: ROLE_PERMS[name] || [],
        mentionable: name === 'bump', reason: 'Desire bot setup-on-boot',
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

  // 1a. Nickname = rank, bot-only: members cannot change their own
  // nickname (da), so [E Rank] name stays true. Strip ChangeNickname
  // from @everyone and every non-staff role; bot keeps Manage Nicknames
  // via its own role. Staff roles keep it for moderation.
  await step('nickname bot-only', async () => {
    for (const role of guild.roles.cache.values()) {
      if (['mod', 'admin', 'owner'].includes(role.name.toLowerCase())) continue;
      if (role.permissions.has(P.ChangeNickname)) {
        await role.setPermissions(role.permissions.remove(P.ChangeNickname),
          'Desire bot: nickname is rank, bot-only');
        done.push(`@${role.name} nickname permission removed`);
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
    const members = await guild.members.fetch();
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

  // 1b. Auto member role: existing humans missing @member get it now
  // (joined before the bot, or while it was offline). Bots excluded.
  await step('auto member sync', async () => {
    const members = await guild.members.fetch();
    const res = await syncMemberRole(members.values(), ctx.roleOf);
    if (res.granted) done.push(`@member granted to ${res.granted} existing member${res.granted === 1 ? '' : 's'}`);
    for (const e of res.errors.slice(0, 5)) errors.push(`auto member ${e}`);
  });

  // 2. Categories + channels in order
  const ordered = [];
  let ticketsCat = null;
  const ensureCatOverwrite = async (cat, target, desired) => {
    if (!cat || !target) return;
    const cur = cat.permissionOverwrites.cache.get(target.id);
    const matches = cur && Object.entries(desired).every(([flag, want]) =>
      want ? cur.allow.has(BigInt(flag)) && !cur.deny.has(BigInt(flag))
           : cur.deny.has(BigInt(flag)) && !cur.allow.has(BigInt(flag)));
    if (!matches)
      await cat.permissionOverwrites.edit(target, desired, { reason: 'Desire bot setup-on-boot' });
  };
  for (const group of STRUCTURE) {
    let cat = guild.channels.cache.find(c =>
      c.type === ChannelType.GuildCategory && normalizeName(c.name) === group.category);
    if (!cat) await step(`category ${group.category}`, async () => {
      cat = await guild.channels.create({ name: styledCategory(group.category), type: ChannelType.GuildCategory, reason: 'Desire bot setup-on-boot' });
      done.push(`category ${styledCategory(group.category)} created`);
    });
    if (cat && cat.name !== styledCategory(group.category))
      await step(`rename category ${group.category}`, async () => { await cat.setName(styledCategory(group.category)); done.push(`category renamed ${styledCategory(group.category)}`); });
    if (cat) ordered.push(cat);
    if (group.category === 'tickets') ticketsCat = cat;
    // Private category (tickets): @everyone cannot see it, staff + bot can.
    if (cat && group.private) {
      await step(`perms category ${group.category}`, async () => {
        await ensureCatOverwrite(cat, everyone, { [P.ViewChannel]: false });
        for (const rn of ['mod', 'admin'])
          if (roles[rn]) await ensureCatOverwrite(cat, roles[rn], {
            [P.ViewChannel]: true, [P.SendMessages]: true, [P.ReadMessageHistory]: true });
        await ensureCatOverwrite(cat, guild.members.me, {
          [P.ViewChannel]: true, [P.SendMessages]: true, [P.ManageChannels]: true,
          [P.ReadMessageHistory]: true, [P.ManageMessages]: true });
      });
    }

    for (const spec of group.channels) {
      let ch = byName(spec.name);
      if (!ch) await step(`channel ${spec.name}`, async () => {
        ch = await guild.channels.create({
          name: spec.name, type: TYPE[spec.type], parent: cat?.id,
          topic: spec.guidelines || spec.topic, reason: 'Desire bot setup-on-boot',
        });
        done.push(`#${spec.name} created`);
      });
      if (!ch) continue;
      ordered.push(ch);
      // Existing channels keep da's order and category: setup only
      // creates missing channels, it never moves or reorders them.
      const topic = spec.guidelines || spec.topic;
      if (topic && 'topic' in ch && ch.topic !== topic)
        await step(`topic #${spec.name}`, async () => { await ch.setTopic(topic); done.push(`#${spec.name} topic set`); });
      if (spec.slowmode != null && 'rateLimitPerUser' in ch && ch.rateLimitPerUser !== spec.slowmode)
        await step(`slowmode #${spec.name}`, async () => { await ch.setRateLimitPerUser(spec.slowmode); done.push(`#${spec.name} slowmode ${spec.slowmode}s`); });
      // Permission overwrites: diff first — an unchanged server must cost
      // zero API edits on boot (was ~60 serial edits every restart).
      const ensureOverwrite = async (target, desired) => {
        if (!target) return;
        const cur = ch.permissionOverwrites.cache.get(target.id);
        const matches = cur && Object.entries(desired).every(([flag, want]) =>
          want ? cur.allow.has(BigInt(flag)) && !cur.deny.has(BigInt(flag))
               : cur.deny.has(BigInt(flag)) && !cur.allow.has(BigInt(flag)));
        if (!matches)
          await ch.permissionOverwrites.edit(target, desired, { reason: 'Desire bot setup-on-boot' });
      };
      await step(`perms #${spec.name}`, () => ensureOverwrite(everyone, permObj(spec.perms)));
      // Bot itself can always work here (sticky/automod)
      await step(`bot perms #${spec.name}`, () => ensureOverwrite(guild.members.me, {
        [P.ViewChannel]: true, [P.SendMessages]: true, [P.EmbedLinks]: true,
        [P.AttachFiles]: true, [P.ReadMessageHistory]: true, [P.ManageMessages]: true,
        [P.UseApplicationCommands]: true, [P.CreatePublicThreads]: true,
        [P.SendMessagesInThreads]: true, [P.Connect]: true, [P.Speak]: true,
      }));
      if (spec.staffOnly) for (const rn of ['mod', 'admin']) {
        if (roles[rn]) await step(`staff perms #${spec.name}`, () =>
          ensureOverwrite(roles[rn], {
            [P.ViewChannel]: true, [P.SendMessages]: true, [P.ReadMessageHistory]: true,
          }));
      }
      // Forum tags (merge, never remove existing)
      if (spec.tags && ch.type === ChannelType.GuildForum) {
        const have = new Set((ch.availableTags || []).map(t => t.name.toLowerCase()));
        const missing = spec.tags.filter(t => !have.has(t));
        if (missing.length) await step(`tags #${spec.name}`, async () => {
          await ch.setAvailableTags([
            ...(ch.availableTags || []).map(t => ({ name: t.name, emoji: t.emoji, moderated: t.moderated })),
            ...missing.map(name => ({ name })),
          ].slice(0, 20));
          done.push(`#${spec.name} tags +${missing.join(', ')}`);
        });
      }
    }
  }

  // 2b. Suppress Discord's own system join message — the bot sends
  // ONE welcome embed; the system one made it look duplicated.
  await step('suppress system welcome', async () => {
    const flags = new SystemChannelFlagsBitField(guild.systemChannelFlags.bitfield)
      .add(SystemChannelFlagsBitField.Flags.SuppressJoinNotifications);
    if (flags.bitfield !== guild.systemChannelFlags.bitfield) {
      await guild.edit({ systemChannelFlags: flags, reason: 'Desire bot: single welcome message' });
      done.push('system welcome suppressed');
    }
  });

  // 2c. Existing open tickets belong in the tickets category (last).
  // Permissions/messages are preserved (lockPermissions: false); normal
  // channels are never moved here.
  if (ticketsCat) await step('move open tickets', async () => {
    for (const ch of guild.channels.cache.values()) {
      if (!isTicketChannel(ch) || ch.parentId === ticketsCat.id) continue;
      await ch.setParent(ticketsCat.id, { lockPermissions: false });
      done.push(`#${ch.name} moved to ${styledCategory('tickets')}`);
    }
  });

  // 2d. Delete obsolete duplicate staff channels (#logs, #report) —
  // exact names, staff category only, never member/ticket/transcript/
  // storage/kept-log channels. Idempotent: second boot deletes none.
  const staffCat = guild.channels.cache.find(c =>
    c.type === ChannelType.GuildCategory && normalizeName(c.name) === 'staff');
  if (staffCat) await step('obsolete channel cleanup', async () => {
    for (const ch of [...guild.channels.cache.values()]) {
      if (!isObsoleteStaffChannel(ch, staffCat.id)) continue;
      await ch.delete('Desire bot: obsolete duplicate log channel');
      done.push(`#${ch.name} deleted (obsolete)`);
    }
  });

  // 2e. Delete removed #daily — exact name, self improvement only.
  // #advice (forum) and #promotion were created above in its place.
  const selfCat = guild.channels.cache.find(c =>
    c.type === ChannelType.GuildCategory &&
    normalizeName(c.name) === 'self improvement');
  if (selfCat) await step('removed daily cleanup', async () => {
    for (const ch of [...guild.channels.cache.values()]) {
      if (!isRemovedDailyChannel(ch, selfCat.id)) continue;
      await ch.delete('Desire bot: daily feature removed');
      done.push('#daily deleted (removed)');
    }
  });

  // 2f. Duplicate cleanup (da 2026-12-29): emoji rename made setup
  // create plain-name copies. Keep the emoji/original channel, delete
  // duplicate copies of structure channels only. Tickets never touched.
  await step('duplicate channel cleanup', async () => {
    const wanted = new Set(STRUCTURE.flatMap(g => g.channels.map(c => c.name)));
    const groups = {};
    for (const ch of guild.channels.cache.values()) {
      const n = normalizeName(ch.name);
      if (!wanted.has(n) || isTicketChannel(ch)) continue;
      (groups[n] ??= []).push(ch);
    }
    for (const [n, list] of Object.entries(groups)) {
      if (list.length < 2) continue;
      list.sort((x, y) => (y.name.includes('・') - x.name.includes('・')) ||
        x.createdTimestamp - y.createdTimestamp);
      for (const dup of list.slice(1)) {
        await dup.delete('Desire bot: duplicate channel cleanup');
        done.push(`#${dup.name} deleted (duplicate of ${n})`);
      }
    }
  });

  // Channel order is da's: setup never reorders existing channels.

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
