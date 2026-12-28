import { EmbedBuilder, PermissionFlagsBits } from 'discord.js';
import { SEP, EMBED_COLOR, FOOTER, AUTHOR } from '../lib/ui.js';
import { Cooldowns, NO_MENTIONS, canUseCommand, accessFor, cooldownKey } from '../lib/access.js';

export { SEP };
// Every Desire embed: author 'Desire' + bot logo, dark colour, NO date/timestamp,
// NO footer unless explicitly asked (da: no bot name in the footer).
export const embed = (title, description, opts = {}) => {
  const e = new EmbedBuilder().setColor(opts.color ?? EMBED_COLOR); // no timestamp (da)
  if (description) e.setDescription(description);
  if (opts.author !== false)
    e.setAuthor({ name: opts.author || AUTHOR, iconURL: opts.authorIcon || undefined });
  if (opts.footer) e.setFooter({ text: opts.footer === true ? FOOTER : opts.footer });
  if (title) e.setTitle(title);
  if (opts.thumbnail) e.setThumbnail(opts.thumbnail);
  if (opts.image) e.setImage(opts.image);
  if (opts.fields?.length) e.addFields(opts.fields);
  return e;
};
// ctx = { client, config, db helpers, embed, SEP, roleOf, channelOf,
//         channelId, log, logTo, isStaff, isOwner, isEnabled, saveSettings }
export function makeContext(client, config, store, extra = {}) {
  // Resolved-id caches: name scans are linear; ids are stable. Entries are
  // validated against the live cache, so deletes/renames self-heal.
  const roleIds = new Map(), channelIds = new Map();
  const roleOf = (guild, key) => {
    const r = config.roles[key];
    if (!r || !guild) return null;
    const ck = `${guild.id}:${key}`, hit = roleIds.get(ck);
    if (hit && guild.roles.cache.has(hit)) return guild.roles.cache.get(hit);
    const found = (r.id && guild.roles.cache.get(r.id)) ||
      (r.name && guild.roles.cache.find(x => x.name.toLowerCase() === r.name)) || null;
    if (found) roleIds.set(ck, found.id); else roleIds.delete(ck);
    return found;
  };
  const channelOf = (guild, key) => {
    const c = config.channels[key];
    if (!c || !guild) return null;
    const ck = `${guild.id}:${key}`, hit = channelIds.get(ck);
    if (hit && guild.channels.cache.has(hit)) return guild.channels.cache.get(hit);
    const found = (c.id && guild.channels.cache.get(c.id)) ||
      (c.name && guild.channels.cache.find(x => x.name.toLowerCase() === c.name)) || null;
    if (found) channelIds.set(ck, found.id); else channelIds.delete(ck);
    return found;
  };
  const channelId = (guild, key) => channelOf(guild, key)?.id || config.channels[key]?.id || '';
  // ctx.embed carries the bot logo automatically.
  const ctxEmbed = (title, description, opts = {}) =>
    embed(title, description, { authorIcon: client.user?.displayAvatarURL?.(), ...opts });
  // Log routing: kind = logs | mod | join | message | voice.
  // Falls back to #logs if the split channel is missing.
  const LOG_KEYS = { logs: 'logs', general: 'logs', mod: 'mod-logs', join: 'join-logs',
    message: 'message-logs', voice: 'voice-logs', bot: 'bot-logs' };
  async function logTo(guild, kind, title, desc, opts = {}) {
    const ch = channelOf(guild, LOG_KEYS[kind] || 'logs') || channelOf(guild, 'logs');
    if (ch?.isTextBased())
      await ch.send({ embeds: [ctxEmbed(title, desc, opts)],
        allowedMentions: opts.allowedMentions || NO_MENTIONS }).catch(() => {});
  }
  const log = (guild, title, desc, kind = 'logs') => logTo(guild, kind, title, desc);
  const isOwner = (member) => !!member && (
    (!!config.ownerId && member.id === config.ownerId) ||
    member.id === member.guild?.ownerId);
  const isStaff = (member) => !!member && (isOwner(member) ||
    member.permissions.has(PermissionFlagsBits.Administrator) ||
    ['mod', 'admin'].some(k => { const r = roleOf(member.guild, k); return r && member.roles.cache.has(r.id); }));
  const isEnabled = (name) => !config.disabledFeatures.includes(name);
  const hasAdminRole = (member) => {
    const r = member?.guild ? roleOf(member.guild, 'admin') : null;
    return !!(r && member.roles?.cache?.has(r.id));
  };
  const isAdmin = (member) => !!member && (isOwner(member) ||
    member.permissions?.has?.(PermissionFlagsBits.Administrator) || hasAdminRole(member));
  // One shared cooldown store for slash, context, prefix and buttons.
  const cooldowns = new Cooldowns();
  const canUse = (command, member) =>
    canUseCommand(command, member, { isOwner, isStaff, hasAdminRole });
  // Returns remaining wait seconds (0 = allowed and consumed).
  const checkCooldown = (command, opts = {}) => {
    const access = accessFor(command);
    if (!access) return 0;
    return cooldowns.check(cooldownKey(command, opts), access.cooldown);
  };
  const checkButtonCooldown = (key, seconds, userId) =>
    cooldowns.check(`button:${key}:${userId}`, seconds);
  return { client, config, ...store, ...extra, embed: ctxEmbed, SEP, roleOf, channelOf, channelId, log, logTo, isStaff, isOwner, isAdmin, hasAdminRole, canUse, cooldowns, checkCooldown, checkButtonCooldown, isEnabled };
}
