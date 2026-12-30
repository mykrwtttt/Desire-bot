import { PermissionFlagsBits } from 'discord.js';
import { loadavg, totalmem, freemem } from 'node:os';
import {
  PREFIX, parseDuration, MAX_TIMEOUT_MS, formatUptime,
  purgeBatches, PURGE_MAX, PURGE_OLD_INDIVIDUAL_CAP,
} from '../lib/moderation.js';
import { helpPage, helpComponents, parseHelpCustomId, resolveHelpPress } from '../lib/help.js';
import { addWarning, warningsToShow, clearWarnings } from '../lib/warnings.js';
import { announceTargetError } from '../lib/announce.js';
import { NO_MENTIONS, denialText, cooldownText, withNoMentions } from '../lib/access.js';
import { UI_BUTTONS, actionButton, linkButton } from '../lib/ui.js';
import { logger } from '../lib/logger.js';
import { cardPayload } from '../lib/cardReply.js';
import { infoCardPng, cardTextLines } from '../lib/playerCard.js';

// Moderation + utility, slash AND prefix (!). Hardcoded Desire behaviour:
// mod/admin role OR the matching Discord permission; guild owner bypasses.
// Every action is logged once to #mod-logs. Music prefix commands live in music.js.
const P = PermissionFlagsBits;
const NEED = {
  purge: P.ManageMessages, ban: P.BanMembers, kick: P.KickMembers,
  timeout: P.ModerateMembers, untimeout: P.ModerateMembers, warn: P.ModerateMembers,
  slowmode: P.ManageChannels, lock: P.ManageChannels, unlock: P.ManageChannels,
  warnings: P.ManageMessages, announce: P.ManageMessages,
};
const MOD_COMMANDS = Object.keys(NEED);

// Paginated /help visibility: admin sees Admin page, staff sees Staff
// page, members never see either (overview included).
const helpLevel = (ctx, member) =>
  ctx.isAdmin?.(member) ? 2 : ctx.isStaff?.(member) ? 1 : 0;

function helpPayload(ctx, guild, member, page = 0, issuedAt = Date.now(), edit = false) {
  const level = helpLevel(ctx, member);
  const view = helpPage(level, page);
  const quickSpecs = view.overview
    ? [actionButton(UI_BUTTONS.map, 'Server map'),
       actionButton(UI_BUTTONS.guide, 'Guide'),
       ...(ctx.channelButtons ? ctx.channelButtons(guild,
         [['Find a partner', 'partner'], ['Get help', 'help']]) : [])]
    : (ctx.channelButtons && view.links.length
        ? ctx.channelButtons(guild, view.links) : []);
  return {
    ...(edit ? { attachments: [] } : {}),
    embeds: [ctx.embed(view.title, view.description,
      { footer: view.footer, image: 'attachment://help.png' })],
    files: [{ attachment: infoCardPng({ title: view.title,
      lines: cardTextLines(view.description), footer: view.footer }),
      name: 'help.png' }],
    components: ctx.buttons
      ? ctx.buttons(...helpComponents({
          ownerId: member.id, level, page: view.page, issuedAt, quickSpecs }))
      : [],
    allowedMentions: NO_MENTIONS,
  };
}

function allowed(ctx, member, cmd) {
  if (!member) return false;
  // Central gate: staff role AND matching Discord permission (admin/owner
  // bypass). Mod role alone no longer bans/locks without the permission.
  if (ctx.canUse) return ctx.canUse(cmd, member);
  if (ctx.isOwner(member)) return true;
  const need = NEED[cmd];
  return !!need && ctx.isStaff(member) && member.permissions.has(need);
}
// Hierarchy guard: can't act on owner / higher-or-equal role / self / bot.
function targetProblem(ctx, actor, target, action) {
  if (!target) return 'user not found';
  if (target.id === actor.id) return `you cannot ${action} yourself`;
  if (target.id === ctx.client.user.id) return 'not me, please';
  if (ctx.isOwner(target)) return 'you cannot do that to the owner';
  if (!ctx.isOwner(actor) &&
      target.roles.highest.position >= actor.roles.highest.position)
    return 'their role is higher than or equal to yours';
  const me = actor.guild.members.me;
  if (target.roles.highest.position >= me.roles.highest.position)
    return 'my role is below theirs, move my role up first';
  return null;
}

async function doPurge(ctx, channel, amount, filter) {
  // filter: null (all) | { userId } | { bots: true }
  let deleted = 0, oldDeleted = 0, scanned = 0;
  const cutoff = Date.now() - 14 * 86400e3;
  for (const batchSize of purgeBatches(amount)) {
    const fetched = await channel.messages.fetch({ limit: 100 }).catch(() => null);
    if (!fetched?.size) break;
    // Never purge pinned messages (sticky/entrance/rules).
    let msgs = [...fetched.values()].filter(m => !m.pinned);
    scanned += msgs.length;
    if (filter?.userId) msgs = msgs.filter(m => m.author.id === filter.userId);
    if (filter?.bots) msgs = msgs.filter(m => m.author.bot);
    msgs = msgs.slice(0, batchSize);
    if (!msgs.length) break;
    const fresh = msgs.filter(m => m.createdTimestamp > cutoff);
    const old = msgs.filter(m => m.createdTimestamp <= cutoff);
    for (const m of msgs) ctx.purgeDeletes?.mark(m.id);
    if (fresh.length === 1) {
      if (await fresh[0].delete().then(() => true).catch(() => false)) deleted += 1;
    }
    else if (fresh.length > 1) {
      const res = await channel.bulkDelete(fresh, true).catch(() => null);
      deleted += res?.size ?? 0;
    }
    // Older than 14 days: Discord bulk-delete refuses them; delete
    // individually up to a cap so one purge can't run forever.
    for (const m of old) {
      if (oldDeleted >= PURGE_OLD_INDIVIDUAL_CAP) break;
      if (await m.delete().then(() => true).catch(() => false)) { deleted += 1; oldDeleted += 1; }
    }
    if (fetched.size < 100) break;
    if (!filter && msgs.length < batchSize) break;
  }
  return { deleted, oldDeleted, scanned };
}

export default {
  name: 'moderation',
  commands: ['help', 'stats', ...MOD_COMMANDS],

  // Shared core: slash and prefix both build `a` (args) + `reply`.
  async run(cmd, a, env, ctx) {
    const { guild, member, channel, reply } = env;
    const log = (title, desc) => ctx.log(guild, title, desc, 'mod');
    const ok = (title, desc, opts, extra = {}) =>
      reply(cardPayload(ctx, { title, desc, ...extra }), opts);
    const err = (desc) => reply(cardPayload(ctx,
      { title: 'not allowed', desc }));
    if (cmd === 'help')
      return reply(helpPayload(ctx, guild, member));
    if (cmd === 'stats') {
      const mem = process.memoryUsage();
      const mb = (n) => `${(n / 1048576).toFixed(0)} MB`;
      const statLines = [`Ping ${Math.max(0, ctx.client.ws.ping)}ms · Uptime ${formatUptime(process.uptime())}`,
        `Members ${guild.memberCount} · Channels ${guild.channels.cache.size}`,
        `Memory ${mb(mem.rss)} (heap ${mb(mem.heapUsed)})`,
        `CPU load ${loadavg().map(n => n.toFixed(2)).join(' / ')}`];
      return reply({ files: [{ attachment: infoCardPng(
          { title: 'stats', lines: statLines, footer: guild.name }),
          name: 'stats.png' }],
        embeds: [ctx.embed('stats', null, { image: 'attachment://stats.png', fields: [
        { name: 'Ping', value: `**${Math.max(0, ctx.client.ws.ping)}ms**`, inline: true },
        { name: 'Uptime', value: formatUptime(process.uptime()), inline: true },
        { name: 'Members', value: `${guild.memberCount}`, inline: true },
        { name: 'Memory', value: `${mb(mem.rss)} (heap ${mb(mem.heapUsed)})`, inline: true },
        { name: 'CPU load', value: loadavg().map(n => n.toFixed(2)).join(' / '), inline: true },
        { name: 'Channels', value: `${guild.channels.cache.size}`, inline: true },
        { name: 'System RAM free', value: `${mb(freemem())} / ${mb(totalmem())}`, inline: true },
        { name: 'Server', value: guild.name, inline: true },
      ] })] });
    }
    if (!allowed(ctx, member, cmd))
      return err(denialText(cmd));

    if (cmd === 'warnings') {
      const targetUser = a.targetUser;
      if (!targetUser) return err('user not found');
      const db = ctx.getDb();
      if (a.subcommand === 'clear') {
        const cleared = clearWarnings(db, targetUser.id);
        ctx.save();
        await log('warnings cleared',
          `» **Member:** ${targetUser.tag} (${targetUser.id})\n\n» **Cleared:** ${cleared} warning(s)\n\n» **By:** ${member.user.tag}`);
        return ok('warnings cleared', cleared
          ? `Cleared **${cleared}** warning(s) for **${targetUser.tag}**.`
          : `**${targetUser.tag}** had no warnings to clear.`);
      }
      const { total, shown, hidden } = warningsToShow(db, targetUser.id);
      if (!total)
        return ok('warnings', `**${targetUser.tag}** has no warnings. Clean record.`);
      const lines = await Promise.all(shown.map(async (w, i) => {
        const by = ctx.client?.users?.cache?.get(w.by)
          || await ctx.client?.users?.fetch?.(w.by).catch(() => null);
        return `**${hidden + i + 1}.** ${String(w.reason || 'no reason given').slice(0, 300)}\n\n» by **${by?.username || 'staff'}**`;
      }));
      return ok(`warnings · ${targetUser.username}`,
        `Total warnings: **${total}**\n\n${ctx.SEP}\n\n${lines.join('\n\n')}` +
        (hidden ? `\n\n» ${hidden} older warning(s) not shown.` : ''));
    }
    if (cmd === 'announce') {
      const target = a.announceChannel || ctx.channelOf(guild, 'news');
      const ping = a.ping || 'none';
      const updatesRole = ping === 'updates' ? ctx.roleOf(guild, 'updates') : null;
      const me = guild.members.me;
      const perms = target?.permissionsFor?.(me);
      const problem = announceTargetError({
        guildId: guild.id,
        targetGuildId: target?.guildId || target?.guild?.id,
        isText: !!target?.isTextBased?.(),
        canSend: !!perms?.has?.(P.SendMessages),
        canEmbed: !!perms?.has?.(P.EmbedLinks),
        ping,
        hasUpdatesRole: !!updatesRole,
      });
      if (problem) return err(problem);
      const message = String(a.message || '').trim()
        .replace(/@everyone|@here/g, '@\u200beveryone')
        .replace(updatesRole ? new RegExp(`<@&${updatesRole.id}>`, 'g') : /$^/, '@updates');
      if (!message) return err('Give the announcement message first.');
      const sent = await target.send({
        content: ping === 'updates' ? `<@&${updatesRole.id}>` : undefined,
        files: [{ attachment: infoCardPng({ title: 'announcement',
          lines: cardTextLines(message) }), name: 'announcement.png' }],
        embeds: [ctx.embed('announcement', message,
          { image: 'attachment://announcement.png' })],
        allowedMentions: ping === 'updates' ? { parse: [], roles: [updatesRole.id] } : { parse: [] },
      }).catch(() => null);
      if (!sent) return err('I could not post there. Check my permissions in that channel.');
      await log('announcement',
        `» **By:** ${member.user.tag}\n\n» **Channel:** <#${target.id}> · ping: ${ping}\n\n» ${message.slice(0, 300)}`);
      return ok('announcement posted',
        `Posted in <#${target.id}>${ping === 'updates' ? ' with an @updates ping' : ''}.\n\n[Jump to announcement](${sent.url})`,
        undefined,
        { components: ctx.buttons ? ctx.buttons([linkButton('Jump to announcement', sent.url)]) : [] });
    }
    if (cmd === 'purge') {
      const amount = Math.min(PURGE_MAX, Math.max(1, a.amount || 0));
      const filter = a.userId ? { userId: a.userId } : a.bots ? { bots: true } : null;
      const r = await doPurge(ctx, channel, amount, filter);
      await log('purge',
        `» **By:** ${member.user.tag}\n\n» **Channel:** <#${channel.id}>\n\n` +
        `» **Cleared:** ${r.deleted} messages` +
        (filter?.bots ? ' (bots only)' : filter?.userId ? ' (one member only)' : '') +
        (r.oldDeleted ? `\n\n» ${r.oldDeleted} old (14d+) deleted individually` : ''));
      return ok('purge done', `**${r.deleted} messages** cleared in <#${channel.id}>` +
        (r.oldDeleted >= PURGE_OLD_INDIVIDUAL_CAP
          ? `\n\nMessages older than 14 days are deleted one by one, up to ${PURGE_OLD_INDIVIDUAL_CAP} per run. Run it again for more.` : ''),
        { autoDeleteSec: 5 });
    }
    if (cmd === 'slowmode') {
      const sec = Math.max(0, Math.min(21600, a.seconds ?? 0));
      await channel.setRateLimitPerUser(sec, `slowmode by ${member.user.tag}`);
      await log('slowmode', `» **By:** ${member.user.tag}\n\n» **Channel:** <#${channel.id}>\n\n» **Slowmode:** ${sec}s`);
      return ok('slowmode', sec ? `**${sec}s** slowmode set in <#${channel.id}>.` : `Slowmode turned off in <#${channel.id}>.`);
    }
    if (cmd === 'lock' || cmd === 'unlock') {
      const readOnly = ['rules', 'news', 'lvl'].some(k => channel.id === ctx.channelId(guild, k));
      if (readOnly || channel.permissionOverwrites.cache.get(guild.roles.everyone.id)?.deny.has('ViewChannel'))
        return err('That channel is read-only or staff-only — lock/unlock does not apply there.');
      const everyone = guild.roles.everyone;
      await channel.permissionOverwrites.edit(everyone, cmd === 'lock'
        ? { SendMessages: false, CreatePublicThreads: false, SendMessagesInThreads: false }
        // Unlock restores neutral (inherit), never force-grants
        // send in a channel that was read-only by design.
        : { SendMessages: null, CreatePublicThreads: null, SendMessagesInThreads: null },
        { reason: `${cmd} by ${member.user.tag}` });
      await log(cmd, `» **By:** ${member.user.tag}\n\n» **Channel:** <#${channel.id}>`);
      return ok(cmd === 'lock' ? 'channel locked' : 'channel unlocked', `<#${channel.id}> is now ${cmd === 'lock' ? 'locked' : 'unlocked'}.`);
    }
    // user-target actions
    const target = a.targetMember;
    const problem = targetProblem(ctx, member, target, cmd);
    if (problem) return err(problem);
    const reason = String(a.reason || 'no reason given').slice(0, 450);
    if (cmd === 'ban') {
      if (!target.bannable && !ctx.isOwner(member)) return err('I cannot ban them (role/permission).');
      await target.ban({ reason: `${reason} — by ${member.user.tag}`,
        deleteMessageSeconds: Math.min(7, a.deleteDays || 0) * 86400 });
      await log('ban', `» **Member:** ${target.user.tag} (${target.id})\n\n» **By:** ${member.user.tag}\n\n» **Reason:** ${reason}`);
      return ok('banned', `**${target.user.tag}** has been banned.\n\n» Reason: ${reason}${dmOk ? '' : '\n\n» Their DMs were closed, so they were not notified.'}`);
    }
    if (cmd === 'kick') {
      if (!target.kickable && !ctx.isOwner(member)) return err('I cannot kick them (role/permission).');
      const dmOk = await target.send(cardPayload(ctx, { title: 'removed from Desire',
        desc: `» Reason: ${reason}\n\nYou can join again from the invite link if you have it.` }))
        .then(() => true).catch(() => false);
      await target.kick(`${reason} — by ${member.user.tag}`);
      await log('kick', `» **Member:** ${target.user.tag} (${target.id})\n\n» **By:** ${member.user.tag}\n\n» **Reason:** ${reason}`);
      return ok('kicked', `**${target.user.tag}** has been kicked.\n\n» Reason: ${reason}${dmOk ? '' : '\n\n» Their DMs were closed, so they were not notified.'}`);
    }
    if (cmd === 'timeout') {
      const ms = parseDuration(a.duration);
      if (!ms) return err('Give the duration like this: `10m`, `1h`, `7d`.');
      if (ms > MAX_TIMEOUT_MS) return err('Timeout can be at most 28 days.');
      await target.timeout(ms, `${reason} — by ${member.user.tag}`);
      await log('timeout', `» **Member:** ${target.user.tag}\n\n» **Duration:** ${a.duration}\n\n» **By:** ${member.user.tag}\n\n» **Reason:** ${reason}`);
      return ok('timeout', `**${target.user.tag}** timed out for **${a.duration}**.\n\n» Reason: ${reason}`);
    }
    if (cmd === 'untimeout') {
      await target.timeout(null, `untimeout by ${member.user.tag}`);
      await log('untimeout', `» **Member:** ${target.user.tag}\n\n» **By:** ${member.user.tag}`);
      return ok('timeout removed', `Timeout removed for **${target.user.tag}**.`);
    }
    if (cmd === 'warn') {
      const count = addWarning(ctx.getDb(), target.id,
        { by: member.id, reason, at: Date.now() });
      ctx.save();
      const dmOk = await target.send(cardPayload(ctx, { title: 'warning',
        desc: `» Reason: ${reason}\n\n» Total warnings: ${count}\n\nPlease follow the rules. We are all here to get better.` }))
        .then(() => true).catch(() => false);
      await log('warn', `» **Member:** ${target.user.tag}\n\n» **Warning:** #${count}\n\n» **By:** ${member.user.tag}\n\n» **Reason:** ${reason}`);
      return ok('warning', `**${target.user.tag}** warned · total **${count}**\n\n» Reason: ${reason}${dmOk ? '' : '\n\n» Their DMs are closed, so they did not see this warning. It is saved on their record.'}`);
    }
  },

  // Paginated /help buttons + page menu. Only the invoker can browse;
  // state lives in the customId, so it survives restarts until expiry.
  async onButton(interaction, ctx) {
    const state = parseHelpCustomId(interaction.customId);
    if (!state) return false;
    const resolved = resolveHelpPress(state, {
      userId: interaction.user.id,
      currentLevel: helpLevel(ctx, interaction.member),
      selectValue: interaction.values?.[0] || null,
    });
    if (resolved.error === 'not-yours') {
      await interaction.reply(cardPayload(ctx, { flags: 64, title: 'help',
        desc: 'This help message belongs to someone else. Run `/help` to get your own.' }))
        .catch(() => {});
      return true;
    }
    if (resolved.error) {
      await interaction.update(cardPayload(ctx, { edit: true,
        components: [], title: 'help',
        desc: 'This help message has expired. Run `/help` again.' }))
        .catch(() => {});
      return true;
    }
    await interaction.update(helpPayload(
      ctx, interaction.guild, interaction.member, resolved.page, resolved.issuedAt, true))
      .catch(() => {});
    return true;
  },

  async onCommand(interaction, ctx) {
    const cmd = interaction.commandName;
    const o = interaction.options;
    const targetUser = o.getUser?.('user');
    const a = {
      amount: o.getInteger?.('amount'), bots: o.getBoolean?.('bots'),
      userId: targetUser?.id, targetUser,
      targetMember: targetUser ? await interaction.guild.members.fetch(targetUser.id).catch(() => null) : null,
      reason: o.getString?.('reason'), duration: o.getString?.('duration'),
      deleteDays: o.getInteger?.('delete-days'), seconds: o.getInteger?.('seconds'),
      subcommand: o.getSubcommand?.(false) || null,
      message: o.getString?.('message'), ping: o.getString?.('ping'),
      announceChannel: o.getChannel?.('channel') || null,
    };
    const ephemeral = ['help', 'stats', 'warnings', 'announce'].includes(cmd);
    await interaction.deferReply(ephemeral ? { flags: 64 } : {}).catch(() => {});
    const reply = async (content, opts = {}) => {
      const payload = typeof content === 'string' ? { content } : content;
      const msg = await interaction.editReply(withNoMentions(payload)).catch(() => null);
      if (opts.autoDeleteSec && msg) setTimeout(() => msg.delete().catch(() => {}), opts.autoDeleteSec * 1000);
      return msg;
    };
    await this.run(cmd, a, { guild: interaction.guild, member: interaction.member, channel: interaction.channel, reply }, ctx);
  },

  // Prefix: !purge 100 · !purge bots 100 · !purge @user 100 · !ban @user reason
  // !kick @user · !timeout @user 1h reason · !untimeout @user · !warn @user reason
  // !slowmode 5 · !lock · !unlock · !ping · !stats · !help
  async onMessage(msg, ctx) {
    if (!msg.content.startsWith(PREFIX)) return true;
    if (!msg.guild || msg.guild.id !== ctx.config.guildId) return true;
    const parts = msg.content.slice(PREFIX.length).trim().split(/\s+/);
    const cmd = (parts.shift() || '').toLowerCase();
    if (cmd === 'ping') {
      const wait = ctx.checkCooldown?.('ping', { userId: msg.author.id }) || 0;
      if (!wait) await msg.reply(cardPayload(ctx, { title: 'pong',
        desc: `» Latency: **${Math.max(0, ctx.client.ws.ping)}ms**`,
        allowedMentions: { parse: [], repliedUser: false } })).catch(() => {});
      return false;
    }
    if (!this.commands.includes(cmd)) return true; // music/other prefix handlers
    const mentioned = msg.mentions.members?.first() || null;
    const nums = parts.filter(p => /^\d+$/.test(p)).map(Number);
    const rest = parts.filter(p => !/^<@!?\d+>$/.test(p));
    const a = { targetMember: mentioned, userId: mentioned?.id };
    if (cmd === 'purge') {
      a.bots = parts.includes('bots');
      a.amount = nums[0] || 100;
    }
    if (cmd === 'slowmode') a.seconds = nums[0] ?? 0;
    if (cmd === 'timeout') {
      a.duration = rest.find(p => parseDuration(p) && /\d/.test(p));
      a.reason = rest.filter(p => p !== a.duration && !/^\d+$/.test(p)).join(' ');
    }
    if (['ban', 'kick', 'warn'].includes(cmd)) a.reason = rest.join(' ');
    const reply = async (content, opts = {}) => {
      const payload = withNoMentions(typeof content === 'string' ? { content } : content);
      const sent = await msg.channel.send(payload).catch(() => null);
      if (opts.autoDeleteSec && sent) setTimeout(() => sent.delete().catch(() => {}), opts.autoDeleteSec * 1000);
      return sent;
    };
    // Same permission + cooldown gates as slash. Permission first so a
    // denied member never burns (or probes) the cooldown.
    if (cmd !== 'help' && cmd !== 'stats' && !allowed(ctx, msg.member, cmd)) {
      await reply(cardPayload(ctx, { title: 'staff only', desc: denialText(cmd) })).catch(() => {});
      return false;
    }
    const wait = ctx.checkCooldown?.(cmd, { userId: msg.author.id,
      targetId: mentioned?.id, channelId: msg.channel.id }) || 0;
    if (wait) {
      await reply(cardPayload(ctx, { title: 'slow down', desc: cooldownText(cmd, wait) })).catch(() => {});
      return false;
    }
    if (cmd === 'purge') await msg.delete().catch(() => {}); // after gates only
    try {
      await this.run(cmd, a, { guild: msg.guild, member: msg.member, channel: msg.channel, reply }, ctx);
    } catch (e) {
      logger.error('moderation-prefix', 'moderation prefix', e.message);
      await reply(cardPayload(ctx, { title: 'error', desc: 'Something went wrong, please check permissions.' })).catch(() => {});
    }
    return false;
  },
};
