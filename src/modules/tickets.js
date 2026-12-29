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
import { transcriptHeader, transcriptPlan, transcriptFileName } from '../lib/logs.js';
import { linkButton } from '../lib/ui.js';
import { logger } from '../lib/logger.js';
import { cardPayload } from '../lib/cardReply.js';
import { infoCardPng } from '../lib/playerCard.js';

// Tickets: /report [reason] -> private channel under the last category
// 《 tickets 》 (owner + staff + bot only), polished embed with rules,
// Claim (staff) + Close (owner/staff) buttons, no public panel.
// One open ticket per user, 10-minute cooldown, max 3 per day.
// Open/claim/close summaries go to #mod-logs only (no #report channel);
// closing first saves the full chat to private #transcripts.
const ticketButtons = (claimed) => [new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId('ticket_claim')
    .setLabel(claimed ? 'Claimed' : 'Claim ticket')
    .setStyle(ButtonStyle.Secondary).setDisabled(!!claimed),
  new ButtonBuilder().setCustomId('ticket_close')
    .setLabel('Close ticket').setStyle(ButtonStyle.Secondary))];
// Fetch the whole ticket chat in order (paginated, capped for safety).
async function fetchTicketMessages(channel) {
  const all = [];
  let before;
  for (let page = 0; page < 20; page++) {
    const batch = await channel.messages.fetch({ limit: 100, before }).catch(() => null);
    if (!batch?.size) break;
    const msgs = [...batch.values()];
    all.push(...msgs);
    before = msgs.at(-1)?.id;
    if (batch.size < 100) break;
  }
  return all.reverse().map(m => ({
    author: m.member?.displayName || m.author?.username || 'member',
    content: m.content || '',
    attachments: [...(m.attachments?.values?.() ?? [])].map(a => a.url).filter(Boolean),
    embeds: m.embeds?.length || 0,
  }));
}
// Save transcript to #transcripts. Returns the header message, or null
// when saving failed (caller must keep the ticket open/retryable).
async function saveTranscript(interaction, ctx, t) {
  const guild = interaction.guild;
  const ch = ctx.channelOf(guild, 'transcripts');
  if (!ch?.isTextBased()) return null;
  const messages = await fetchTicketMessages(interaction.channel);
  const owner = guild.members.cache.get(t.userId);
  const claimed = t.claimedBy ? guild.members.cache.get(t.claimedBy) : null;
  const header = transcriptHeader({
    SEP: ctx.SEP, ticketName: interaction.channel.name,
    ownerName: owner?.user.username || 'member',
    claimedByName: claimed?.user.username || null,
    closedByName: interaction.user.username,
    reason: t.reason, status: 'Closed', count: messages.length,
  });
  const plan = transcriptPlan(messages);
  if (plan.mode === 'file') {
    return ch.send({ allowedMentions: { parse: [] },
      embeds: [ctx.embed('ticket transcript', header,
        { image: 'attachment://ticket.png' })],
      files: [{ attachment: infoCardPng({ title: 'ticket transcript',
          lines: [interaction.channel.name, 'Transcript saved for staff.'] }),
          name: 'ticket.png' },
        { attachment: Buffer.from(plan.text, 'utf8'),
        name: transcriptFileName(interaction.channel.name) }],
    }).catch(() => null);
  }
  let first = null;
  const chunks = plan.chunks.length ? plan.chunks : ['(no messages in this ticket)'];
  for (let i = 0; i < chunks.length; i++) {
    const sent = await ch.send({ allowedMentions: { parse: [] },
      ...(i === 0 ? { files: [{ attachment: infoCardPng(
        { title: 'ticket transcript',
          lines: [interaction.channel.name, 'Transcript saved for staff.'] }),
        name: 'ticket.png' }] } : {}),
      embeds: [ctx.embed(i === 0 ? 'ticket transcript' : 'ticket transcript (continued)',
        i === 0 ? `${header}\n\n\`\`\`\n${chunks[i]}\n\`\`\`` : `\`\`\`\n${chunks[i]}\n\`\`\``,
        i === 0 ? { image: 'attachment://ticket.png' } : {})],
    }).catch(() => null);
    if (!sent) return null;
    first ??= sent;
  }
  return first;
}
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
      if (found) { ctx.save(); logger.info('tickets', `rediscovered ${found} open ticket(s)`); }
    });
  },
  async onCommand(interaction, ctx) {
    const { client, config, getDb, save, embed, SEP, roleOf, log } = ctx;
    const guild = interaction.guild, db = getDb();
    this.creating ??= new Set();
    if (this.creating.has(interaction.user.id)) return interaction.reply(cardPayload(ctx, { flags: 64, title: 'ticket', desc: 'One second, your ticket is being created…' }));
    this.creating.add(interaction.user.id);
    try { return await this.createTicket(interaction, ctx); } finally { this.creating.delete(interaction.user.id); }
  },
  async createTicket(interaction, ctx) {
    const { client, config, getDb, save, embed, SEP, roleOf, log } = ctx;
    const guild = interaction.guild, db = getDb();
    await interaction.deferReply({ flags: 64 });
    const trec = ctx.user(interaction.user.id);
    const existing = Object.entries(db.tickets).find(([, t]) => t.userId === interaction.user.id && t.open);
    if (existing) {
      const alive = await guild.channels.fetch(existing[0]).catch(() => null);
      if (alive) return interaction.editReply(cardPayload(ctx, { edit: true,
        title: 'ticket already open',
        desc: `${SEP}\n\n» You already have an open ticket: <#${existing[0]}>\n\n${SEP}`, 
        components: ctx.buttons ? ctx.buttons([linkButton('Open ticket',
          `https://discord.com/channels/${guild.id}/${existing[0]}`)]) : [] }));
      existing[1].open = false; save();
    }
    // Cooldown/cap are consumed only once a ticket actually gets created.
    if (trec.lastTicketAt && Date.now()-trec.lastTicketAt < 600_000)
      return interaction.editReply(cardPayload(ctx, { edit: true, title: 'ticket', desc: 'Please wait a few minutes before opening another ticket.' }));
    if ((trec.ticketDay?.date === istDateString() ? trec.ticketDay.count : 0) >= 3)
      return interaction.editReply(cardPayload(ctx, { edit: true, title: 'ticket', desc: 'Ticket limit reached for today. Staff will help with your existing tickets.' }));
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
    const reason = cleanTicketReason(interaction.options?.getString?.('reason') ?? interaction._ticketReason);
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
      files: [{ attachment: infoCardPng({ title: 'support ticket',
        lines: [interaction.user.username, reason || 'Support ticket',
          'Staff will reply here soon.'] }), name: 'ticket.png' }],
      embeds: [embed('Support ticket', ticketEmbedText({
        SEP, reason, ownerName: interaction.user.username, status: 'Open' }),
        { image: 'attachment://ticket.png' })],
      components: ticketButtons(false),
    }).catch(() => null);
    if (first) { db.tickets[ch.id].messageId = first.id; save(); }
    await log(guild, 'ticket opened',
      `» **Member:** ${interaction.user.tag}\n\n» **Ticket:** <#${ch.id}>\n\n» **Reason:** ${reason}`, 'mod');
    return interaction.editReply(cardPayload(ctx, { edit: true,
      title: 'ticket opened',
      desc: `${SEP}\n\n» Staff will reply soon in <#${ch.id}>.\n\n» Please do not ping staff inside the ticket.\n\n${SEP}`, 
      components: ctx.buttons ? ctx.buttons([linkButton('Open ticket',
        `https://discord.com/channels/${guild.id}/${ch.id}`)]) : [] }));
  },
  async onModal(interaction, ctx) {
    if (interaction.customId !== 'ticket:create') return false;
    const wait = ctx.checkCooldown?.('report', { userId: interaction.user.id });
    if (wait) {
      await interaction.reply(cardPayload(ctx, { flags: 64, title: 'ticket', desc: 'Please wait a little before opening another ticket.' }));
      return true;
    }
    interaction._ticketReason = interaction.fields.getTextInputValue('reason');
    this.creating ??= new Set();
    if (this.creating.has(interaction.user.id)) {
      await interaction.reply(cardPayload(ctx, { flags: 64, title: 'ticket', desc: 'One second, your ticket is being created…' }));
      return true;
    }
    this.creating.add(interaction.user.id);
    try { await this.createTicket(interaction, ctx); }
    finally { this.creating.delete(interaction.user.id); }
    return true;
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
    if (!t) { await interaction.reply(cardPayload(ctx, { flags: 64, title: 'ticket', desc: 'This is not a ticket channel.' })); return true; }
    if (interaction.customId === 'ticket_claim') {
      if (!ctx.isStaff(interaction.member)) {
        await interaction.reply(cardPayload(ctx, { flags: 64, title: 'ticket', desc: 'Only staff can claim a ticket.' }));
        return true;
      }
      if (t.claimedBy === interaction.user.id) {
        await interaction.reply(cardPayload(ctx, { flags: 64, title: 'ticket', desc: 'You have already claimed this ticket.' }));
        return true;
      }
      if (t.claimedBy && t.claimedBy !== interaction.user.id) {
        await interaction.reply(cardPayload(ctx, { flags: 64, title: 'ticket', desc: 'This ticket is already claimed by another staff member.' }));
        return true;
      }
      t.claimedBy = interaction.user.id; ctx.save();
      const owner = interaction.guild.members.cache.get(t.userId);
      await ctx.log(interaction.guild, 'ticket claimed',
        `» **Ticket:** <#${interaction.channel.id}>\n\n» **Claimed by:** ${interaction.user.tag}`, 'mod');
      // Update the first embed in place: status Claimed, no duplicate mention.
      await interaction.update({ allowedMentions: { parse: [] },
        attachments: [],
        files: [{ attachment: infoCardPng({ title: 'support ticket',
          lines: [owner?.user.username || 'member',
            `Claimed by ${interaction.user.username}`,
            'Support will reach out here.'] }), name: 'ticket.png' }],
        embeds: [ctx.embed('Support ticket', ticketEmbedText({
          SEP: ctx.SEP, reason: t.reason, status: 'Claimed',
          ownerName: owner?.user.username || 'member',
          claimedByName: interaction.user.username }),
          { image: 'attachment://ticket.png' })],
        components: ticketButtons(true) }).catch(async () => {
        await interaction.reply(cardPayload(ctx, { flags: 64, title: 'ticket', desc: 'Ticket claimed. Support will reach out here.' })).catch(() => {});
      });
      return true;
    }
    if (t.open === false) {
      await interaction.reply(cardPayload(ctx, { flags: 64, title: 'ticket', desc: 'This ticket is already closing.' }));
      return true;
    }
    if (interaction.user.id !== t.userId && !ctx.isStaff(interaction.member)) {
      await interaction.reply(cardPayload(ctx, { flags: 64, title: 'ticket', desc: 'Only the ticket owner or staff can close this.' }));
      return true;
    }
    await interaction.deferReply({ flags: 64 }).catch(() => {});
    // Transcript first: if saving fails the ticket stays open and
    // retryable — the chat is never lost by closing.
    const transcript = await saveTranscript(interaction, ctx, t);
    if (!transcript) {
      await ctx.log(interaction.guild, 'transcript failed',
        `» **Ticket:** <#${interaction.channel.id}>\n\n» Transcript could not be saved, so the ticket was kept open.`, 'bot');
      await interaction.editReply(cardPayload(ctx, { edit: true, title: 'ticket',
        desc: 'I could not save the transcript, so this ticket stays open. Please try closing again in a moment.' })).catch(() => {});
      return true;
    }
    t.open = false; ctx.save();
    await ctx.log(interaction.guild, 'ticket closed',
      `» **Ticket:** ${interaction.channel.name}\n\n» **Closed by:** ${interaction.user.tag}\n\n` +
      `» **Transcript:** [jump to transcript](${transcript.url})`, 'mod');
    await interaction.editReply(cardPayload(ctx, { edit: true,
      title: 'ticket closing',
      desc: `${ctx.SEP}\n\n» Transcript saved for staff.\n\n» This ticket is closing now.\n\n${ctx.SEP}`,
      components: ctx.buttons ? ctx.buttons([linkButton('View transcript', transcript.url)]) : [],
    })).catch(() => {});
    setTimeout(() => interaction.channel.delete().catch(() => {}), 2_000);
    return true;
  },
};
