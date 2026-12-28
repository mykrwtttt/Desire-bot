import {
  PermissionFlagsBits, ChannelType,
  ActionRowBuilder, ButtonBuilder, ButtonStyle,
} from 'discord.js';

// Tickets: /report [reason] -> private channel (user + mod/admin), grey close
// button, no public panel. One open ticket per user.
export default {
  name: 'tickets',
  commands: ['report', 'ticket'],
  async onCommand(interaction, ctx) {
    const { client, config, getDb, save, embed, SEP, roleOf, log } = ctx;
    const guild = interaction.guild, db = getDb();
    this.creating ??= new Set();
    if (this.creating.has(interaction.user.id)) return interaction.reply({ ephemeral: true, embeds: [embed('🎫 ticket', 'One second, your ticket is being created…')] });
    this.creating.add(interaction.user.id);
    try { return await this.createTicket(interaction, ctx); } finally { this.creating.delete(interaction.user.id); }
  },
  async createTicket(interaction, ctx) {
    const { client, config, getDb, save, embed, SEP, roleOf, log } = ctx;
    const guild = interaction.guild, db = getDb();
    await interaction.deferReply({ ephemeral: true });
    const existing = Object.entries(db.tickets).find(([, t]) => t.userId === interaction.user.id && t.open);
    if (existing) {
      const alive = await guild.channels.fetch(existing[0]).catch(() => null);
      if (alive) return interaction.editReply({ embeds: [embed('🎫 ticket already open', `You already have an open ticket: <#${existing[0]}>`)] });
      existing[1].open = false; save();
    }
    const overwrites = [
      { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: interaction.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] },
      { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels] },
    ];
    for (const k of (interaction.commandName === 'report' ? ['admin'] : ['mod', 'admin'])) { const r = roleOf(guild, k); if (r) overwrites.push({ id: r.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] }); }
    // Owner (da) always sees tickets: guild owner + OWNER_ID env if set.
    for (const oid of new Set([guild.ownerId, config.ownerId].filter(Boolean))) overwrites.push({ id: oid, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] });
    const ch = await guild.channels.create({
      name: `ticket-${interaction.user.username}`.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 90),
      type: ChannelType.GuildText,
      parent: ctx.channelId(guild, 'ticket-category') || undefined,
      permissionOverwrites: overwrites,
    });
    db.tickets[ch.id] = { userId: interaction.user.id, open: true, createdAt: Date.now() }; save();
    const reason = (interaction.options.getString('reason') || 'no reason given').slice(0, 500);
    await ch.send({
      content: `${interaction.user}`,
      embeds: [embed('🎫 ticket', `${SEP}\n» ${reason}\n» staff will reply here. close with the button below.`)],
      components: [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('ticket_close').setLabel('close ticket').setStyle(ButtonStyle.Secondary))],
    });
    const reportCh = ctx.channelOf(guild, 'report');
    if (reportCh?.isTextBased()) await reportCh.send({ embeds: [embed('🎫 new ticket',
      `» ${interaction.user.tag} · ${reason}\n\n» Ticket: <#${ch.id}>`)] }).catch(() => {});
    await log(guild, '🎫 ticket opened', `» ${interaction.user.tag} · ${reason} · <#${ch.id}>`, 'mod');
    return interaction.editReply({ embeds: [embed('🎫 ticket opened', `Staff will reply soon: ${ch} 🤍`)] });
  },
  async onButton(interaction, ctx) {
    if (interaction.customId !== 'ticket_close') return false;
    const db = ctx.getDb(), t = db.tickets[interaction.channel.id];
    if (!t) { await interaction.reply({ ephemeral: true, embeds: [ctx.embed('🎫 ticket', 'This is not a ticket channel.')] }); return true; }
    if (interaction.user.id !== t.userId && !ctx.isStaff(interaction.member)) {
      await interaction.reply({ ephemeral: true, embeds: [ctx.embed('🎫 ticket', 'Only the ticket owner or staff can close this.')] });
      return true;
    }
    t.open = false; ctx.save();
    await ctx.log(interaction.guild, '🎫 ticket closed', `» <#${interaction.channel.id}> closed by ${interaction.user.tag}`, 'mod');
    await interaction.reply({ embeds: [ctx.embed('🎫 ticket closing', 'This ticket is closing… 🤍')] });
    setTimeout(() => interaction.channel.delete().catch(() => {}), 2_000);
    return true;
  },
};
