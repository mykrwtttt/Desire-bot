import { EmbedBuilder, PermissionFlagsBits } from 'discord.js';
import { SEP, EMBED_COLOR, FOOTER } from '../lib/ui.js';

export { SEP };
export const embed = (title, description, opts = {}) => {
  const e = new EmbedBuilder().setColor(EMBED_COLOR).setDescription(description);
  if (opts.footer !== false) e.setFooter({ text: FOOTER });
  if (opts.author) e.setAuthor({ name: opts.author, iconURL: opts.authorIcon || undefined });
  if (title) e.setTitle(title);
  return e;
};
// ctx = { client, config, db helpers, embed, SEP, roleOf, channelOf,
//         channelId, log, isStaff, isOwner, isEnabled, saveSettings }
// Every feature module receives ctx; modules never import each other.
// Channels/roles resolve by /setup-picked ID first, then by name fallback.
export function makeContext(client, config, store, extra = {}) {
  const roleOf = (guild, key) => {
    const r = config.roles[key];
    if (!r) return null;
    return (r.id && guild.roles.cache.get(r.id)) ||
      (r.name && guild.roles.cache.find(x => x.name.toLowerCase() === r.name)) || null;
  };
  const channelOf = (guild, key) => {
    const c = config.channels[key];
    if (!c || !guild) return null;
    return (c.id && guild.channels.cache.get(c.id)) ||
      (c.name && guild.channels.cache.find(x => x.name.toLowerCase() === c.name)) || null;
  };
  const channelId = (guild, key) => channelOf(guild, key)?.id || config.channels[key]?.id || '';
  async function log(guild, title, desc) {
    const ch = channelOf(guild, 'logs');
    if (ch?.isTextBased()) await ch.send({ embeds: [embed(title, desc)] }).catch(() => {});
  }
  // Owner = da: OWNER_ID / /setup owner-id if set, else/alongside guild owner.
  const isOwner = (member) => !!member && (
    (!!config.ownerId && member.id === config.ownerId) ||
    member.id === member.guild?.ownerId);
  const isStaff = (member) => !!member && (isOwner(member) ||
    member.permissions.has(PermissionFlagsBits.Administrator) ||
    ['mod', 'admin'].some(k => { const r = roleOf(member.guild, k); return r && member.roles.cache.has(r.id); }));
  const isEnabled = (name) => !config.disabledFeatures.includes(name);
  return { client, config, ...store, ...extra, embed, SEP, roleOf, channelOf, channelId, log, isStaff, isOwner, isEnabled };
}
