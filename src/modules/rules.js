import { Events, ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle } from 'discord.js';
import { findOwnEmbed } from '../lib/stateless.js';
import { RULES_BANNER_B64 } from '../lib/rulesBanner.js';
import { RULES_BUTTONS, serverMapText, guideText } from '../lib/rulesGuide.js';
import { logger } from '../lib/logger.js';

// Rules embed: the bot itself posts + pins it in #rules on boot if missing.
// Idempotent: tracked message id in data, else history/pin scan for own
// rules embed. Existing embed is edited to current text, never duplicated.
export const RULES_TITLE = 'Rules';
const LEGACY_TITLES = [RULES_TITLE, 'Read this first', 'Desire — read this first', '🤍 Desire — read this first'];
export const rulesText = (SEP) =>
  `${SEP}\n\n` +
  `**Chat:**\n\n` +
  `Respect everyone. No hate, no mocking someone who is trying.\n` +
  `No spam, no self-promo, no NSFW.\n` +
  `No links anywhere except #promotion — every other channel removes them.\n` +
  `Keep it clean. No drama, no fighting in chat.\n` +
  `Be honest. Fake progress helps no one.\n` +
  `Help when you can. Everyone here is fixing something.\n` +
  `Use the right channel. Problems go to #help, lessons go to #resources, server updates are in #news.\n` +
  `We don't force you to speak English, but it is advised to use English at least around people who only speak English.\n` +
  `No leaking anyone's personal info or screenshots.\n` +
  `Listen to staff. Their word is final.\n\n` +
  `${SEP}\n\n` +
  `**Voice:**\n\n` +
  `No screaming, no ear-rape.\n` +
  `Keep lounge chill. Focus is for silent work — speaking and soundboard are off there on purpose, so nobody disturbs anyone.\n` +
  `Camera is your choice. Keep it clean — nothing abusive, inappropriate or NSFW on camera or screen share. No recording, screenshots or sharing anyone's video without their permission.\n\n` +
  `${SEP}\n\n` +
  `**Note:**\n\n` +
  `Use common sense. If it is wrong, it is wrong, even if it is not written here.\n` +
  `Admins can change these rules anytime. Staying here means you accept the current rules.\n\n` +
  `${SEP}\n\n` +
  `» Break a rule and you are out. Simple.`;

async function ensureRules(guild, ctx) {
  const ch = ctx.channelOf(guild, 'rules');
  if (!ch?.isTextBased()) return;
  const db = ctx.getDb(); db.rules ??= {};
  // No author line (server name). Banner image at BOTTOM of embed,
  // server map / guide buttons below — real interaction buttons that
  // open an ephemeral map/guide embed (link buttons to #news/#intro
  // showed nothing useful). Same tracked message is edited in place
  // on every boot — never delete + repost, so text, banner and
  // buttons stay changeable without reposting.
  const payload = { allowedMentions: { parse: [] },
    embeds: [ctx.embed(RULES_TITLE, rulesText(ctx.SEP),
      { author: false, image: 'attachment://rules-banner.jpg' })],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(RULES_BUTTONS.map).setLabel('server map').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(RULES_BUTTONS.guide).setLabel('guide').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(RULES_BUTTONS.ticket).setLabel('open ticket').setStyle(ButtonStyle.Secondary))],
    files: [{ attachment: Buffer.from(RULES_BANNER_B64, 'base64'), name: 'rules-banner.jpg' }],
  };
  // Server is source of truth (stateless boot): scan pins + history
  // first; saved id is only a fallback cache.
  const pins = await ch.messages.fetchPins().catch(() => null);
  let msg = findOwnEmbed(pins?.items?.map(i => i.message) || [], ctx.client.user.id, LEGACY_TITLES);
  if (!msg) {
    const hist = await ch.messages.fetch({ limit: 50 }).catch(() => null);
    msg = findOwnEmbed(hist, ctx.client.user.id, LEGACY_TITLES);
  }
  if (!msg && db.rules[guild.id])
    msg = await ch.messages.fetch(db.rules[guild.id]).catch(() => null);
  if (msg) {
    // Edit in place; if re-attaching the banner fails, edit text/buttons only.
    await msg.edit(payload).catch(() => msg.edit({ allowedMentions: { parse: [] }, embeds: payload.embeds, components: payload.components }).catch(() => {}));
    if (!msg.pinned) await msg.pin().catch(() => {});
  } else {
    msg = await ch.send(payload).catch(() => null);
    if (msg) await msg.pin().catch(() => {});
  }
  if (msg) { db.rules[guild.id] = msg.id; ctx.save(); }
  // Cleanup: old duplicate rules/banner embeds (e.g. Discohook era with a
  // banner image) are removed; the tracked rules message itself is only
  // ever edited, never deleted.
  const hist = await ch.messages.fetch({ limit: 50 }).catch(() => null);
  for (const m of hist?.values() ?? []) {
    if (msg && m.id === msg.id) continue;
    const e = m.embeds[0];
    if (e && (m.author.bot || m.webhookId) &&
        (LEGACY_TITLES.includes(e.title) || /rules/i.test(e.title || '')))
      await m.delete().catch(() => {});
  }
}
export default {
  name: 'rules',
  register(ctx) {
    ctx.client.once(Events.ClientReady, (c) => {
      // After bootsetup creates/fixes #rules.
      setTimeout(async () => {
        const guild = c.guilds.cache.get(ctx.config.guildId);
        if (guild && ctx.isEnabled('rules'))
          await ensureRules(guild, ctx).catch(e => logger.error('rules', 'rules', e.message));
      }, 12_000);
    });
    ctx.client.on(Events.GuildCreate, (g) =>
      setTimeout(() => ensureRules(g, ctx).catch(() => {}), 12_000));
  },
  async onButton(interaction, ctx) {
    if (interaction.customId === RULES_BUTTONS.ticket) {
      const modal = new ModalBuilder().setCustomId('ticket:create')
        .setTitle('Open a ticket')
        .addComponents(new ActionRowBuilder().addComponents(
          new TextInputBuilder().setCustomId('reason')
            .setLabel('What do you need help with?')
            .setStyle(TextInputStyle.Paragraph).setRequired(false)
            .setMaxLength(500).setPlaceholder('Tell staff what happened…')));
      await interaction.showModal(modal);
      return true;
    }
    if (interaction.customId !== RULES_BUTTONS.map &&
        interaction.customId !== RULES_BUTTONS.guide) return false;
    const guild = interaction.guild;
    const mention = (key) => {
      const ch = guild ? ctx.channelOf(guild, key) : null;
      return ch ? `<#${ch.id}>` : `#${key}`;
    };
    const isMap = interaction.customId === RULES_BUTTONS.map;
    await interaction.reply({ allowedMentions: { parse: [] },
      ephemeral: true,
      embeds: [ctx.embed(isMap ? 'Server map' : 'Guide',
        isMap ? serverMapText(mention, ctx.SEP) : guideText(mention, ctx.SEP))],
    });
    return true;
  },
};
