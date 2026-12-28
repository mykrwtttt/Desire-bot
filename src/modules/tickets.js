import {
  PermissionFlagsBits, ChannelType,
  ActionRowBuilder, ButtonBuilder, ButtonStyle,
} from 'discord.js';
import { Events } from 'discord.js';
import { isTicketChannel, ticketOwnerFromChannel } from '../lib/stateless.js';
import { dailyCap } from '../lib/anticheat.js';
import { istDateString } from '../lib/social.js';
import { ticketEmbedText, cleanTicketReason } from '../lib/ticket.js';
import { styledCategory, normalizeName } from '../lib/structure.js';

// Tickets: /report [reason] -> private channel under the last category
// 《 tickets 》 (owner + staff + bot only), polished embed with rules,
// Claim (staff) + Close (owner/staff) buttons, no public panel.
// One open ticket per user, 10-minute cooldown, max 3 per day.
const ticketButtons = (claimed) => [new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId('ticket_claim')
    .setLabel(claimed ? 'Claimed' : 'Claim ticket')
    .setStyle(ButtonStyle.Secondary).setDisabled(!!claimed),
  new ButtonBuilder().setCustomId('ticket_close')
    .setLabel('Close ticket').setStyle(ButtonStyle.Secondary))];
export default {
  name: 'tickets',
  commands: ['report'],
  // Stateless boot: rediscover open ticket channels from the server.
  register(ctx) {
    ctx.client.once(Events.ClientReady, async (c) => {
      const guild = c.guilds.cache.get(ctx.config.guildId);
      if (!guild) return;
      await guild.channels.fetch().catch(() => {});
      const db = ctx.getDb(); let found = 0;
      const staff = [guild.ownerId, ctx.config.ownerId].filter(Boolean);
      for (const ch of guild.channels.cache.values()) {
        if (!isTicketChannel(ch)) continue;
        const owner = ticketOwnerFromChannel(ch, c.user.id, staff);
        if (owner && !db.tickets[ch.id]?.open) {
          db.tickets[ch.id] = { userId: owner, open: true, createdAt: ch.createdTimestamp || Date.now(), rediscovered: true };
          found++;
        }
      }
      if (found) { ctx.save(); console.log(`tickets: rediscovered ${found} open ticket(s)`); }
    });
  },
  async onCommand(interaction, ctx) {
    const { client, config, getDb, save, embed, SEP, roleOf, log } = ctx;
    const guild = interaction.guild, db = getDb();
    this.creating ??= new Set();
    if (this.creating.has(interaction.user.id)) return interaction.reply({ allowedMentions: { parse: [] }, ephemeral: true, embeds: [embed('ticket', 'One second, your ticket is being created…')] });
    this.creating.add(interaction.user.id);
    try { return await this.createTicket(interaction, ctx); } finally { this.creating.delete(interaction.user.id); }
  },
  async createTicket(interaction, ctx) {
    const { client, config, getDb, save, embed, SEP, roleOf, log } = ctx;
    const guild = interaction.guild, db = getDb();
    await interaction.deferReply({ ephemeral: true });
    const trec = ctx.user(interaction.user.id);
    const existing = Object.entries(db.tickets).find(([, t]) => t.userId === interaction.user.id && t.open);
    if (existing) {
      const alive = await guild.channels.fetch(existing[0]).catch(() => null);
      if (alive) return interaction.editReply({ allowedMentions: { parse: [] }, embeds: [embed('ticket already open', `You already have an open ticket: <#${existing[0]}>`)] });
      existing[1].open = false; save();
    }
    // Cooldown/cap are consumed only once a ticket actually gets created.
    if (trec.lastTicketAt && Date.now()-trec.lastTicketAt < 600_000)
      return interaction.editReply({ allowedMentions: { parse: [] }, embeds: [embed('ticket', 'Please wait a few minutes before opening another ticket.')] });
    if ((trec.ticketDay?.date === istDateString() ? trec.ticketDay.count : 0) >= 3)
      return interaction.editReply({ allowedMentions: { parse: [] }, embeds: [embed('ticket', 'Ticket limit reached for today. Staff will help with your existing tickets.')] });
    const overwrites = [
      { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: interaction.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] },
      { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels] },
    ];
    for (const k of ['mod', 'admin']) { const r = roleOf(guild, k); if (r) overwrites.push({ id: r.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] }); }
    // Owner (da) always sees tickets: guild owner + OWNER_ID env if set.
    for (const oid of new Set([guild.ownerId, config.ownerId].filter(Boolean))) overwrites.push({ id: oid, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] });
    // Dedicated last category 《 tickets 》 — find it, or create it private
    // if bootsetup has not run yet. Only ticket channels go inside.
    let parent = ctx.channelOf(guild, 'ticket-category');
    if (!parent || parent.type !== ChannelType.GuildCategory)
      parent = guild.channels.cache.find(c =>
        c.type === ChannelType.GuildCategory && normalizeName(c.name) === 'tickets');
    if (!parent) {
      const catOverwrites = [
        { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
        { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels] },
      ];
      for (const k of ['mod', 'admin']) { const r = roleOf(guild, k); if (r) catOverwrites.push({ id: r.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] }); }
      parent = await guild.channels.create({
        name: styledCategory('tickets'), type: ChannelType.GuildCategory,
        permissionOverwrites: catOverwrites, reason: 'Desire bot: ticket category',
      }).catch(() => null);
    }
    const reason = cleanTicketReason(interaction.options.getString('reason'));
    const ch = await guild.channels.create({
      name: `ticket-${interaction.user.username}`.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 90),
      type: ChannelType.GuildText,
      parent: parent?.id || undefined,
      topic: `ticket-owner:${interaction.user.id}`,
      permissionOverwrites: overwrites,
    });
    db.tickets[ch.id] = { userId: interaction.user.id, open: true, createdAt: Date.now(), reason, claimedBy: null };
    trec.lastTicketAt = Date.now(); dailyCap(trec, 'ticketDay', istDateString(), 3); save();
    // Single outside mention for the owner ping; none inside the embed.
    const first = await ch.send({ allowedMentions: { parse: [], users: [interaction.user.id] },
      content: `${interaction.user}`,
      embeds: [embed('Support ticket', ticketEmbedText({
        SEP, reason, ownerName: interaction.user.username, status: 'Open' }))],
      components: ticketButtons(false),
    }).catch(() => null);
    if (first) { db.tickets[ch.id].messageId = first.id; save(); }
    const reportCh = ctx.channelOf(guild, 'report');
    if (reportCh?.isTextBased()) await reportCh.send({ allowedMentions: { parse: [] }, embeds: [embed('new ticket',
      `» ${interaction.user.tag} · ${reason}\n\n» Ticket: <#${ch.id}>`)] }).catch(() => {});
    await log(guild, 'ticket opened', `» ${interaction.user.tag} · ${reason} · <#${ch.id}>`, 'mod');
    return interaction.editReply({ allowedMentions: { parse: [] }, embeds: [embed('ticket opened', `Staff will reply soon: ${ch}`)] });
  },
  async onButton(interaction, ctx) {
    if (!['ticket_close', 'ticket_claim'].includes(interaction.customId)) return false;
    const db = ctx.getDb();
    let t = db.tickets[interaction.channel.id];
    if (!t && isTicketChannel(interaction.channel)) { // data lost: rediscover
      const owner = ticketOwnerFromChannel(interaction.channel, ctx.client.user.id,
        [interaction.guild.ownerId, ctx.config.ownerId].filter(Boolean));
      if (owner) t = db.tickets[interaction.channel.id] = { userId: owner, open: true };
    }
    if (!t) { await interaction.reply({ allowedMentions: { parse: [] }, ephemeral: true, embeds: [ctx.embed('ticket', 'This is not a ticket channel.')] }); return true; }
    if (interaction.customId === 'ticket_claim') {
      if (!ctx.isStaff(interaction.member)) {
        await interaction.reply({ allowedMentions: { parse: [] }, ephemeral: true, embeds: [ctx.embed('ticket', 'Only staff can claim a ticket.')] });
        return true;
      }
      if (t.claimedBy && t.claimedBy !== interaction.user.id) {
        await interaction.reply({ allowedMentions: { parse: [] }, ephemeral: true, embeds: [ctx.embed('ticket', 'This ticket is already claimed by another staff member.')] });
        return true;
      }
      t.claimedBy = interaction.user.id; ctx.save();
      const owner = interaction.guild.members.cache.get(t.userId);
      await ctx.log(interaction.guild, 'ticket claimed', `» <#${interaction.channel.id}> claimed by ${interaction.user.tag}`, 'mod');
      // Update the first embed in place: status Claimed, no duplicate mention.
      await interaction.update({ allowedMentions: { parse: [] },
        embeds: [ctx.embed('Support ticket', ticketEmbedText({
          SEP: ctx.SEP, reason: t.reason, status: 'Claimed',
          ownerName: owner?.user.username || 'member',
          claimedByName: interaction.user.username }))],
        components: ticketButtons(true) }).catch(async () => {
        await interaction.reply({ allowedMentions: { parse: [] }, ephemeral: true,
          embeds: [ctx.embed('ticket', 'Ticket claimed. Support will reach out here.')] }).catch(() => {});
      });
      return true;
    }
    if (interaction.user.id !== t.userId && !ctx.isStaff(interaction.member)) {
      await interaction.reply({ allowedMentions: { parse: [] }, ephemeral: true, embeds: [ctx.embed('ticket', 'Only the ticket owner or staff can close this.')] });
      return true;
    }
    t.open = false; ctx.save();
    await ctx.log(interaction.guild, 'ticket closed', `» <#${interaction.channel.id}> closed by ${interaction.user.tag}`, 'mod');
    await interaction.reply({ allowedMentions: { parse: [] }, embeds: [ctx.embed('ticket closing', 'This ticket is closing…')] });
    setTimeout(() => interaction.channel.delete().catch(() => {}), 2_000);
    return true;
  },
};
