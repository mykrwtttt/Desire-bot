import { PermissionFlagsBits } from 'discord.js';
import { parseDuration, MAX_TIMEOUT_MS } from '../lib/moderation.js';
import { helpPage, helpComponents, parseHelpCustomId, resolveHelpPress } from '../lib/help.js';
import { addWarning, warningsToShow, clearWarnings } from '../lib/warnings.js';
import { NO_MENTIONS, denialText, withNoMentions } from '../lib/access.js';
import { UI_BUTTONS, actionButton } from '../lib/ui.js';
import { helpCardPng } from '../lib/playerCard.js';
import { withRenderSlot } from '../lib/renderQueue.js';
import { cardPayload } from '../lib/cardReply.js';

// Moderation + /help, slash only (da, 2026-12-31 simplification):
// merged /warn give|show|clear, /ban ban|unban, /timeout set|remove.
// Staff role AND the matching Discord permission; admin/owner bypass.
// Every action is logged once to #mod-logs.
const P = PermissionFlagsBits;
const NEED = {
  warn: P.ModerateMembers,
  ban: P.BanMembers,
  timeout: P.ModerateMembers,
};

// Paginated /help visibility: admin sees Admin page, staff sees Staff
// page, members never see either (overview included).
const helpTier = (ctx, member) =>
  ctx.isAdmin?.(member) ? 2 : ctx.isStaff?.(member) ? 1 : 0;

async function helpPayload(ctx, guild, member, page = 0, issuedAt = Date.now(), edit = false) {
  const tier = helpTier(ctx, member);
  const view = helpPage(tier, page, (key) => ctx.chanMention ? ctx.chanMention(guild, key) : `the ${key} channel`);
  // Overview = da's HELP card + category selector only
  // (2026-12-31): no explanation text anywhere in /help.
  if (view.overview) return {
    ...(edit ? { attachments: [] } : {}),
    embeds: [ctx.embed('', view.description, { author: false,
      image: 'attachment://help.png',
      footer: view.footer })],
    files: [{ attachment: await withRenderSlot(async () => helpCardPng({})),
      name: 'help.png' }],
    components: ctx.buttons
      ? ctx.buttons(...helpComponents({
          ownerId: member.id, tier, page: view.page, issuedAt }))
      : [],
    allowedMentions: NO_MENTIONS,
  };
  return {
    ...(edit ? { attachments: [] } : {}),
    embeds: [ctx.embed(view.title, view.description,
      { footer: view.footer })],
    components: ctx.buttons
      ? ctx.buttons(...helpComponents({
          ownerId: member.id, tier, page: view.page, issuedAt }))
      : [],
    allowedMentions: NO_MENTIONS,
  };
}

function allowed(ctx, member, cmd) {
  if (!member) return false;
  // Central gate: staff role AND matching Discord permission (admin/owner
  // bypass). Mod role alone does not ban/timeout without the permission.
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

export default {
  name: 'moderation',
  commands: ['help', 'warn', 'ban', 'timeout', 'purge'],

  async run(cmd, sub, a, env, ctx) {
    const { guild, member, reply } = env;
    const log = (title, desc) => ctx.log(guild, title, desc, 'mod');
    const ok = (title, desc) => reply(cardPayload(ctx, { title, desc }));
    const err = (desc) => reply(cardPayload(ctx,
      { title: 'not allowed', desc }));
    if (cmd === 'help')
      return reply(await helpPayload(ctx, guild, member));
    if (!allowed(ctx, member, cmd))
      return err(denialText(cmd));
    const reason = String(a.reason || 'no reason given').slice(0, 450);
    if (cmd === 'purge') {
      let left = Math.min(1000, Math.max(1, a.amount || 0));
      let deleted = 0;
      while (left > 0) {
        const batch = await env.channel.bulkDelete(Math.min(100, left), true).catch(() => null);
        if (!batch?.size) break;
        deleted += batch.size; left -= batch.size;
        if (batch.size < 100) break;
      }
      await log('purge', `» **Channel:** <#${env.channel.id}>\n\n» **Deleted:** ${deleted}\n\n» **By:** ${member.user.tag}`);
      return ok('purge', `Deleted **${deleted}** message(s).`);
    }

    // Warning history works by user id, member or not.
    if (cmd === 'warn' && (sub === 'show' || sub === 'clear')) {
      const targetUser = a.targetUser;
      if (!targetUser) return err('user not found');
      const db = ctx.getDb();
      if (sub === 'clear') {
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

    // Unban works for a user who is not in the server, so there is no
    // member/hierarchy check — just self/bot/owner guards by id.
    if (cmd === 'ban' && sub === 'unban') {
      const targetUser = a.targetUser;
      if (!targetUser) return err('user not found');
      if (targetUser.id === member.id) return err('you cannot unban yourself');
      if (targetUser.id === ctx.client.user.id) return err('not me, please');
      const unbanned = await guild.members.unban(targetUser.id,
        `${reason} — by ${member.user.tag}`).catch(() => null);
      if (!unbanned)
        return err(`**${targetUser.tag}** is not banned, or I could not unban them.`);
      await log('unban', `» **Member:** ${targetUser.tag} (${targetUser.id})\n\n» **By:** ${member.user.tag}\n\n» **Reason:** ${reason}`);
      return ok('unbanned', `**${targetUser.tag}** has been unbanned.\n\n» Reason: ${reason}`);
    }

    // Remaining actions target a current member.
    const target = a.targetMember;
    const action = cmd === 'warn' ? 'warn' : cmd === 'ban' ? 'ban'
      : sub === 'remove' ? 'remove a timeout from' : 'timeout';
    const problem = targetProblem(ctx, member, target, action);
    if (problem) return err(problem);

    if (cmd === 'warn') { // give
      const count = addWarning(ctx.getDb(), target.id,
        { by: member.id, reason, at: Date.now() });
      ctx.save();
      const dmOk = await target.send(cardPayload(ctx, { title: 'warning',
        desc: `» Reason: ${reason}\n\n» Total warnings: ${count}\n\nPlease follow the rules. We are all here to get better.` }))
        .then(() => true).catch(() => false);
      await log('warn', `» **Member:** ${target.user.tag}\n\n» **Warning:** #${count}\n\n» **By:** ${member.user.tag}\n\n» **Reason:** ${reason}`);
      return ok('warning', `**${target.user.tag}** warned · total **${count}**\n\n» Reason: ${reason}${dmOk ? '' : '\n\n» Their DMs are closed, so they did not see this warning. It is saved on their record.'}`);
    }
    if (cmd === 'ban') { // ban
      if (!target.bannable && !ctx.isOwner(member)) return err('I cannot ban them (role/permission).');
      // DM attempt first — after the ban there is no way to reach them.
      const dmOk = await target.send(cardPayload(ctx, { title: 'banned from Desire',
        desc: `» Reason: ${reason}` }))
        .then(() => true).catch(() => false);
      await target.ban({ reason: `${reason} — by ${member.user.tag}`,
        deleteMessageSeconds: Math.min(7, Math.max(0, a.deleteDays || 0)) * 86400 });
      await log('ban', `» **Member:** ${target.user.tag} (${target.id})\n\n» **By:** ${member.user.tag}\n\n» **Reason:** ${reason}`);
      return ok('banned', `**${target.user.tag}** has been banned.\n\n» Reason: ${reason}${dmOk ? '' : '\n\n» Their DMs were closed, so they were not notified.'}`);
    }
    if (cmd === 'timeout' && sub === 'set') {
      const ms = parseDuration(a.duration);
      if (!ms) return err('Give the duration like this: `10m`, `1h`, `7d`.');
      if (ms > MAX_TIMEOUT_MS) return err('Timeout can be at most 28 days.');
      await target.timeout(ms, `${reason} — by ${member.user.tag}`);
      await log('timeout', `» **Member:** ${target.user.tag}\n\n» **Duration:** ${a.duration}\n\n» **By:** ${member.user.tag}\n\n» **Reason:** ${reason}`);
      return ok('timeout', `**${target.user.tag}** timed out for **${a.duration}**.\n\n» Reason: ${reason}`);
    }
    if (cmd === 'timeout' && sub === 'remove') {
      await target.timeout(null, `timeout removed by ${member.user.tag}`);
      await log('timeout removed', `» **Member:** ${target.user.tag}\n\n» **By:** ${member.user.tag}`);
      return ok('timeout removed', `Timeout removed for **${target.user.tag}**.`);
    }
    return err('Unknown command.');
  },

  // Paginated /help buttons + page menu. Only the invoker can browse;
  // state lives in the customId, so it survives restarts until expiry.
  async onButton(interaction, ctx) {
    const state = parseHelpCustomId(interaction.customId);
    if (!state) return false;
    const resolved = resolveHelpPress(state, {
      userId: interaction.user.id,
      currentTier: helpTier(ctx, interaction.member),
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
    await interaction.update(await helpPayload(
      ctx, interaction.guild, interaction.member, resolved.page, resolved.issuedAt, true))
      .catch(() => {});
    return true;
  },

  async onCommand(interaction, ctx) {
    const cmd = interaction.commandName;
    const o = interaction.options;
    const sub = o.getSubcommand?.(false) || null;
    // Instant defer first — member fetch / card render happen after, so
    // the reply never waits on them. Help and warning history are private.
    const ephemeral = cmd === 'help' ||
      (cmd === 'warn' && (sub === 'show' || sub === 'clear'));
    await interaction.deferReply(ephemeral ? { flags: 64 } : {}).catch(() => {});
    const targetUser = o.getUser?.('user');
    const a = {
      targetUser,
      targetMember: targetUser
        ? await interaction.guild.members.fetch(targetUser.id).catch(() => null)
        : null,
      reason: o.getString?.('reason'),
      duration: o.getString?.('duration'),
      deleteDays: o.getInteger?.('delete-days'),
      amount: o.getInteger?.('amount'),
    };
    const reply = async (content) => {
      const payload = typeof content === 'string' ? { content } : content;
      return interaction.editReply(withNoMentions(payload)).catch(() => null);
    };
    await this.run(cmd, sub, a,
      { guild: interaction.guild, member: interaction.member, reply, channel: interaction.channel }, ctx);
  },
};
