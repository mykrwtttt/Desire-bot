import { EmbedBuilder, PermissionFlagsBits, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder } from 'discord.js';
import { SEP, EMBED_COLOR, AUTHOR, cleanTitle, polishedBody, channelButton, buttonRow } from '../lib/ui.js';
import { AutomodDeleteGuard } from '../lib/logs.js';
import { Cooldowns, NO_MENTIONS, canUseCommand, accessFor, cooldownKey } from '../lib/access.js';

export { SEP };
// Every Desire embed: author 'Desire' + bot logo, dark colour, NO date/timestamp,
// NO footer unless explicitly asked (da: no bot name in the footer).
export const embed = (title, description, opts = {}) => {
  const e = new EmbedBuilder().setColor(opts.color ?? EMBED_COLOR); // no timestamp (da)
  let desc = opts.sections ? polishedBody(opts.sections) : description;
  // Discord embed description cap: truncate instead of the
  // whole message failing to send.
  if (desc && desc.length > 4096) desc = desc.slice(0, 4093) + '…';
  if (desc) e.setDescription(desc);
  if (opts.author !== false)
    e.setAuthor({ name: opts.author || AUTHOR, iconURL: opts.authorIcon || undefined });
  // Footer only when explicitly asked. Welcome/leave ask for
  // "Desire" + logo; help asks for "X of Y • Desire".
  if (opts.footer && opts.footer !== true &&
      (!/desire/i.test(opts.footer) || opts.footer === 'Desire' ||
       /^\d+ of \d+ • Desire$/.test(opts.footer)))
    e.setFooter({ text: cleanTitle(opts.footer), iconURL: opts.footerIcon || undefined });
  if (title) e.setTitle(cleanTitle(title));
  if (opts.thumbnail) e.setThumbnail(opts.thumbnail);
  if (opts.image) e.setImage(opts.image);
  if (opts.fields?.length) e.addFields(opts.fields.slice(0, 25).map(f => ({ ...f, name: cleanTitle(f.name), value: String(f.value || '—').slice(0, 1024) })));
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
    // Decoration-proof: ﹒chat matches chat, ﹒mod-logs matches
    // mod-logs, ~ 𝘁𝗶𝗰𝗸𝗲𝘁𝘀 matches tickets.
    const norm = (s) => String(s || '').normalize('NFKD')
      .toLowerCase().replace(/[^a-z0-9]/g, '');
    const found = (c.id && guild.channels.cache.get(c.id)) ||
      (c.name && guild.channels.cache.find(x => norm(x.name) === norm(c.name))) || null;
    if (found) channelIds.set(ck, found.id); else channelIds.delete(ck);
    return found;
  };
  const channelId = (guild, key) => channelOf(guild, key)?.id || config.channels[key]?.id || '';
  // ctx.embed carries the bot logo automatically.
  const ctxEmbed = (title, description, opts = {}) =>
    embed(title, description, { authorIcon: client.user?.displayAvatarURL?.(), footerIcon: client.user?.displayAvatarURL?.(), ...opts });
  // Button rows from pure specs (lib/ui.js). Link buttons need a real
  // URL; action buttons need a handler. Empty rows are dropped.
  const buttons = (...rows) => rows
    .map(row => buttonRow(row))
    .filter(row => row.length)
    .map(row => new ActionRowBuilder().addComponents(row.map(spec =>
      spec.kind === 'select'
        ? new StringSelectMenuBuilder().setCustomId(spec.customId)
            .setPlaceholder(spec.placeholder || 'Choose')
            .addOptions((spec.options || []).slice(0, 25).map(o => ({
              label: o.label, value: o.value,
              description: o.description || undefined, default: !!o.default })))
        : spec.kind === 'link'
        ? new ButtonBuilder().setLabel(spec.label).setStyle(ButtonStyle.Link).setURL(spec.url)
        : new ButtonBuilder().setCustomId(spec.customId).setLabel(spec.label)
            .setStyle(ButtonStyle[spec.style] || ButtonStyle.Secondary)
            .setDisabled(!!spec.disabled))));
  // Link buttons to named Desire channels, resolved live from the guild
  // so a renamed/missing channel never renders a dead link.
  const channelButtons = (guild, pairs) => buttonRow(pairs.map(([label, key]) =>
    channelButton(label, guild?.id, channelId(guild, key))));
  // Log routing: one event, one log message, one correct channel
  // (lib/logs.js). Kinds: mod | message | join | voice | bot | transcripts.
  // General #logs is deleted: unknown/general events go to #bot-logs,
  // and a missing specific channel falls back to #bot-logs only.
  const LOG_KEYS = { general: 'bot-logs', mod: 'mod-logs', join: 'join-logs',
    message: 'message-logs', voice: 'voice-logs', bot: 'bot-logs',
    transcripts: 'transcripts' };
  async function logTo(guild, kind, title, desc, opts = {}) {
    const ch = channelOf(guild, LOG_KEYS[kind] || 'bot-logs') || channelOf(guild, 'bot-logs');
    if (!ch?.isTextBased()) return null;
    // Log embeds never ping and never repeat a user/role mention inside.
    const cleanDesc = desc ? String(desc)
      .replace(/<@[!&]?\d+>/g, '@mention').replace(/@(everyone|here)\b/g, '@ $1') : desc;
    const body = cleanDesc && !cleanDesc.startsWith(SEP)
      ? `${SEP}\n\n${cleanDesc}\n\n${SEP}` : cleanDesc;
    return ch.send({ embeds: [ctxEmbed(title, body, opts)],
      components: opts.components || [], files: opts.files || [],
      allowedMentions: opts.allowedMentions || NO_MENTIONS }).catch(() => null);
  }
  const log = (guild, title, desc, kind = 'bot') => logTo(guild, kind, title, desc);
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
  // Shared dedupe guards: automod/purge deletions must not also create
  // ordinary message-delete logs (one event, one log message).
  const automodDeletes = new AutomodDeleteGuard();
  const purgeDeletes = new AutomodDeleteGuard();
  return { client, config, ...store, ...extra, embed: ctxEmbed, SEP, buttons, channelButtons, roleOf, channelOf, channelId, log, logTo, isStaff, isOwner, isAdmin, hasAdminRole, canUse, cooldowns, checkCooldown, checkButtonCooldown, isEnabled, automodDeletes, purgeDeletes };
}
