import { PermissionFlagsBits } from 'discord.js';
import { loadavg, totalmem, freemem } from 'node:os';
import {
  PREFIX, parseDuration, MAX_TIMEOUT_MS, formatUptime,
  purgeBatches, PURGE_MAX, PURGE_OLD_INDIVIDUAL_CAP, helpText, helpFields,
} from '../lib/moderation.js';

// Moderation + utility, slash AND prefix (!). Hardcoded Desire behaviour:
// mod/admin role OR the matching Discord permission; guild owner bypasses.
// Every action is logged to #logs. Music prefix commands live in music.js.
const P = PermissionFlagsBits;
const NEED = {
  purge: P.ManageMessages, ban: P.BanMembers, kick: P.KickMembers,
  timeout: P.ModerateMembers, untimeout: P.ModerateMembers, warn: P.ModerateMembers,
  slowmode: P.ManageChannels, lock: P.ManageChannels, unlock: P.ManageChannels,
};
const MOD_COMMANDS = Object.keys(NEED);

function allowed(ctx, member, cmd) {
  if (!member) return false;
  if (ctx.isOwner(member) || ctx.isStaff(member)) return true;
  const need = NEED[cmd];
  return need ? member.permissions.has(need) : true;
}
// Hierarchy guard: can't act on owner / higher-or-equal role / self / bot.
function targetProblem(ctx, actor, target, action) {
  if (!target) return 'user ni mila';
  if (target.id === actor.id) return `khud ko ${action} ni kar sakte`;
  if (target.id === ctx.client.user.id) return 'mujhe hi? ni bhai';
  if (ctx.isOwner(target)) return 'owner ko ni kar sakte';
  if (!ctx.isOwner(actor) &&
      target.roles.highest.position >= actor.roles.highest.position)
    return 'uski role tumse upar/barabar hai';
  const me = actor.guild.members.me;
  if (target.roles.highest.position >= me.roles.highest.position)
    return 'meri role usse neeche hai, pehle meri role upar karo';
  return null;
}

async function doPurge(ctx, channel, amount, filter) {
  // filter: null (all) | { userId } | { bots: true }
  let deleted = 0, oldDeleted = 0, scanned = 0;
  const cutoff = Date.now() - 14 * 86400e3;
  for (const batchSize of purgeBatches(amount)) {
    const fetched = await channel.messages.fetch({ limit: 100 }).catch(() => null);
    if (!fetched?.size) break;
    let msgs = [...fetched.values()];
    scanned += msgs.length;
    if (filter?.userId) msgs = msgs.filter(m => m.author.id === filter.userId);
    if (filter?.bots) msgs = msgs.filter(m => m.author.bot);
    msgs = msgs.slice(0, batchSize);
    if (!msgs.length) break;
    const fresh = msgs.filter(m => m.createdTimestamp > cutoff);
    const old = msgs.filter(m => m.createdTimestamp <= cutoff);
    if (fresh.length === 1) { await fresh[0].delete().catch(() => {}); deleted += 1; }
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
  commands: ['help', 'commands', 'stats', 'load', ...MOD_COMMANDS],

  // Shared core: slash and prefix both build `a` (args) + `reply`.
  async run(cmd, a, env, ctx) {
    const { guild, member, channel, reply } = env;
    const log = (title, desc) => ctx.log(guild, title, desc, 'mod');
    const ok = (title, desc, opts) => reply({ embeds: [ctx.embed(title, desc)] }, opts);
    const err = (desc) => reply({ embeds: [ctx.embed('🤍 Desire', desc)] });
    if (cmd === 'help' || cmd === 'commands')
      return reply({ embeds: [ctx.embed('🤍 Desire commands', null, { fields: helpFields() })] });
    if (cmd === 'stats' || cmd === 'load') {
      const mem = process.memoryUsage();
      const mb = (n) => `${(n / 1048576).toFixed(0)} MB`;
      return reply({ embeds: [ctx.embed('📊 Desire stats',
        `${ctx.SEP}\n» ping: **${Math.max(0, ctx.client.ws.ping)}ms**\n» uptime: ${formatUptime(process.uptime())}\n` +
        `» memory: ${mb(mem.rss)} (heap ${mb(mem.heapUsed)})\n` +
        `» CPU load (1/5/15m): ${loadavg().map(n => n.toFixed(2)).join(' / ')}\n` +
        `» system RAM free: ${mb(freemem())} / ${mb(totalmem())}\n` +
        `» server: ${guild.name} · ${guild.memberCount} members · ${guild.channels.cache.size} channels`)] });
    }
    if (!allowed(ctx, member, cmd))
      return err('Ye command sirf mod/admin ke liye hai.');

    if (cmd === 'purge') {
      const amount = Math.min(PURGE_MAX, Math.max(1, a.amount || 0));
      const filter = a.userId ? { userId: a.userId } : a.bots ? { bots: true } : null;
      const r = await doPurge(ctx, channel, amount, filter);
      await log('purge', `${member.user.tag} ne #${channel.name} me ${r.deleted} messages saaf kiye` +
        (filter?.bots ? ' (bots only)' : filter?.userId ? ` (<@${filter.userId}> only)` : '') +
        (r.oldDeleted ? ` · ${r.oldDeleted} purane (14d+) individually` : ''));
      return ok('🧹 purge done', `**${r.deleted} messages** saaf ho gaye in <#${channel.id}>` +
        (r.oldDeleted >= PURGE_OLD_INDIVIDUAL_CAP
          ? `\n\n14 din se purane ek-ek karke max ${PURGE_OLD_INDIVIDUAL_CAP} tak hi delete hote hai, phir se chalao.` : ''),
        { autoDeleteSec: 5 });
    }
    if (cmd === 'slowmode') {
      const sec = Math.max(0, Math.min(21600, a.seconds ?? 0));
      await channel.setRateLimitPerUser(sec, `slowmode by ${member.user.tag}`);
      await log('slowmode', `${member.user.tag} · #${channel.name} · ${sec}s`);
      return ok('🐌 slowmode', sec ? `<#${channel.id}> me **${sec}s** slowmode lag gaya.` : `<#${channel.id}> ka slowmode band ho gaya.`);
    }
    if (cmd === 'lock' || cmd === 'unlock') {
      const everyone = guild.roles.everyone;
      await channel.permissionOverwrites.edit(everyone,
        { SendMessages: cmd === 'lock' ? false : null },
        { reason: `${cmd} by ${member.user.tag}` });
      await log(cmd, `${member.user.tag} · #${channel.name}`);
      return ok(cmd === 'lock' ? '🔒 channel locked' : '🔓 channel unlocked', `<#${channel.id}> ${cmd === 'lock' ? 'lock' : 'unlock'} ho gaya.`);
    }
    // user-target actions
    const target = a.targetMember;
    const problem = targetProblem(ctx, member, target, cmd);
    if (problem) return err(problem);
    const reason = a.reason || 'no reason given';
    if (cmd === 'ban') {
      if (!target.bannable && !ctx.isOwner(member)) return err('Mai isko ban ni kar sakta (role/permission).');
      await target.ban({ reason: `${reason} — by ${member.user.tag}`,
        deleteMessageSeconds: Math.min(7, a.deleteDays || 0) * 86400 });
      await log('ban', `${target.user.tag} (${target.id}) · by ${member.user.tag} · ${reason}`);
      return ok('🔨 banned', `**${target.user.tag}** ban ho gaya.\n\n» Reason: ${reason}`);
    }
    if (cmd === 'kick') {
      if (!target.kickable && !ctx.isOwner(member)) return err('Mai isko kick ni kar sakta (role/permission).');
      await target.kick(`${reason} — by ${member.user.tag}`);
      await log('kick', `${target.user.tag} (${target.id}) · by ${member.user.tag} · ${reason}`);
      return ok('👢 kicked', `**${target.user.tag}** kick ho gaya.\n\n» Reason: ${reason}`);
    }
    if (cmd === 'timeout') {
      const ms = parseDuration(a.duration);
      if (!ms) return err('Duration aise do: `10m`, `1h`, `7d`.');
      if (ms > MAX_TIMEOUT_MS) return err('Timeout max 28 din ka hota hai.');
      await target.timeout(ms, `${reason} — by ${member.user.tag}`);
      await log('timeout', `${target.user.tag} · ${a.duration} · by ${member.user.tag} · ${reason}`);
      return ok('⏳ timeout', `**${target.user.tag}** ko **${a.duration}** timeout mila.\n\n» Reason: ${reason}`);
    }
    if (cmd === 'untimeout') {
      await target.timeout(null, `untimeout by ${member.user.tag}`);
      await log('untimeout', `${target.user.tag} · by ${member.user.tag}`);
      return ok('✅ timeout removed', `**${target.user.tag}** ka timeout hat gaya.`);
    }
    if (cmd === 'warn') {
      const db = ctx.getDb();
      db.warnings ??= {};
      (db.warnings[target.id] ??= []).push({ by: member.id, reason, at: Date.now() });
      ctx.save();
      const count = db.warnings[target.id].length;
      await target.send({ embeds: [ctx.embed('⚠️ Desire warning', `» Reason: ${reason}\n\n» Total warnings: ${count}\n\nRules follow karo, hum sab yaha better banne aaye hai. 🤍`)] }).catch(() => {});
      await log('warn', `${target.user.tag} · warning #${count} · by ${member.user.tag} · ${reason}`);
      return ok('⚠️ warning', `**${target.user.tag}** ko warning mili · total **${count}**\n\n» Reason: ${reason}`);
    }
  },

  async onCommand(interaction, ctx) {
    const cmd = interaction.commandName;
    const o = interaction.options;
    const targetUser = o.getUser?.('user');
    const a = {
      amount: o.getInteger?.('amount'), bots: o.getBoolean?.('bots'),
      userId: targetUser?.id,
      targetMember: targetUser ? await interaction.guild.members.fetch(targetUser.id).catch(() => null) : null,
      reason: o.getString?.('reason'), duration: o.getString?.('duration'),
      deleteDays: o.getInteger?.('delete-days'), seconds: o.getInteger?.('seconds'),
    };
    const ephemeral = ['help', 'commands', 'stats', 'load'].includes(cmd);
    await interaction.deferReply({ ephemeral }).catch(() => {});
    const reply = async (content, opts = {}) => {
      const payload = typeof content === 'string' ? { content } : content;
      const msg = await interaction.editReply(payload).catch(() => null);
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
    const parts = msg.content.slice(PREFIX.length).trim().split(/\s+/);
    const cmd = (parts.shift() || '').toLowerCase();
    if (cmd === 'ping') { await msg.reply({ embeds: [ctx.embed('🏓 pong', `» Latency: **${Math.max(0, ctx.client.ws.ping)}ms**`)] }).catch(() => {}); return false; }
    if (!this.commands.includes(cmd)) return true; // music/other prefix handlers
    const mentioned = msg.mentions.members?.first() || null;
    const nums = parts.filter(p => /^\d+$/.test(p)).map(Number);
    const rest = parts.filter(p => !/^<@!?\d+>$/.test(p));
    const a = { targetMember: mentioned, userId: mentioned?.id };
    if (cmd === 'purge') {
      a.bots = parts.includes('bots');
      a.amount = nums[0] || 100;
      await msg.delete().catch(() => {}); // command message bhi saaf
    }
    if (cmd === 'slowmode') a.seconds = nums[0] ?? 0;
    if (cmd === 'timeout') {
      a.duration = rest.find(p => parseDuration(p) && /\d/.test(p));
      a.reason = rest.filter(p => p !== a.duration && !/^\d+$/.test(p)).join(' ');
    }
    if (['ban', 'kick', 'warn'].includes(cmd)) a.reason = rest.join(' ');
    const reply = async (content, opts = {}) => {
      const payload = typeof content === 'string' ? { content } : content;
      const sent = await msg.channel.send(payload).catch(() => null);
      if (opts.autoDeleteSec && sent) setTimeout(() => sent.delete().catch(() => {}), opts.autoDeleteSec * 1000);
      return sent;
    };
    try {
      await this.run(cmd, a, { guild: msg.guild, member: msg.member, channel: msg.channel, reply }, ctx);
    } catch (e) {
      console.error('moderation prefix:', e.message);
      await reply('kuch gadbad hui, permission check karo').catch(() => {});
    }
    return false;
  },
};
