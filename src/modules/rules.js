import { Events, ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle } from 'discord.js';
import { ENTRANCE_BANNER_B64 } from '../lib/rulesBanner.js';
import { RULES_BUTTONS, serverMapText, guideText, splitEmbedText } from '../lib/rulesGuide.js';
import { normalizeName } from '../lib/structure.js';
import { logger } from '../lib/logger.js';
import { ENTRANCE_EMBED_COLOR, PANEL_COLORS } from '../lib/ui.js';
import { infoCardPng, cardTextLines } from '../lib/playerCard.js';

// Entrance card (da, 2026-12-29): ONE editable message, first in
// ﹒entrance — one embed starting directly with the welcome text
// (no author/logo line), banner image below the text inside the
// same embed so it is exactly the embed's width, then Ticket /
// Server map / Guide buttons. The bot finds its own existing card
// (the old rules card included) by tracked id, pin or history scan
// and edits it in place on every boot. It is never deleted and
// reposted, so the text, banner and buttons can change anytime
// without losing the first position in the channel.
export const ENTRANCE_TEXT = `# Welcome to the server.

A place to chill, work on things, learn, and meet people. Before exploring, take a moment to understand how things work here.

### ━━━ SERVER RULES
**01. Respect everyone.** No hate, harassment, mocking, or unnecessary drama.

**02. Keep it clean.** No NSFW, spam, self-promotion, or unsolicited advertising.

**03. Use the right channels.** Keep conversations organised and on-topic.

**04. No unnecessary conflict.** Don't start arguments or disturb the community.

**05. Be genuine.** No fake progress, misleading claims, or impersonation.

**06. Respect privacy.** Never share someone's personal information, screenshots, or recordings without permission.

**07. Voice etiquette.** No screaming, ear-rape, or disturbing people who are working.

**08. Listen to staff.** Staff decisions are final. Contact them through a ticket if you have an issue.

### ━━━ BEFORE YOU START
Explore the server map, read the guide, and open a ticket if you need assistance.

Use common sense. If something is obviously wrong, don't do it just because it isn't explicitly listed.

**Break a rule, face the consequences. Simple.**`;

const LEGACY_TITLES = ['Rules', 'Read this first', 'Desire — read this first', '🤍 Desire — read this first'];
const BUTTON_IDS = [RULES_BUTTONS.ticket, RULES_BUTTONS.map, RULES_BUTTONS.guide];

// The bot's own entrance card, current or legacy rules version:
// recognised by its heading, a legacy title, or its buttons — so a
// future text change still finds and edits the same message.
export function isOwnEntranceCard(m, botId) {
  if (!m || m.author?.id !== botId) return false;
  const embeds = m.embeds || [];
  if (embeds.some(e => LEGACY_TITLES.includes(e.title) ||
      String(e.description || '').startsWith('# Welcome to the server')))
    return true;
  const ids = (m.components || []).flatMap(row =>
    (row.components || []).map(c => c.customId || c.custom_id));
  return ids.some(id => BUTTON_IDS.includes(id));
}

// ﹒entrance today, plain entrance/rules if da renames it back.
export function findEntranceChannel(guild, ctx) {
  const direct = ctx.channelOf?.(guild, 'rules');
  if (direct?.isTextBased?.() &&
      ['entrance', 'rules'].includes(normalizeName(direct.name)))
    return direct;
  return [...(guild?.channels?.cache?.values?.() || [])]
    .find(c => ['entrance', 'rules'].includes(normalizeName(c.name)) &&
      c.isTextBased?.()) || null;
}

export async function ensureEntrance(guild, ctx) {
  const ch = findEntranceChannel(guild, ctx);
  if (!ch) return null; // no entrance channel: create nothing
  const db = ctx.getDb(); db.rules ??= {};
  const payload = { allowedMentions: { parse: [] },
    embeds: [
      // No author/logo line — starts directly with "# Welcome".
      // Banner is the embed image, below the text and exactly as
      // wide as the embed above it (a separate image embed renders
      // narrower than the text embed in Discord).
      ctx.embed('', ENTRANCE_TEXT,
        { author: false, image: 'attachment://entrance-banner.jpg',
          color: ENTRANCE_EMBED_COLOR }),
    ],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(RULES_BUTTONS.ticket).setLabel('Ticket').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(RULES_BUTTONS.map).setLabel('Server map').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(RULES_BUTTONS.guide).setLabel('Guide').setStyle(ButtonStyle.Secondary))],
    // Drop the old banner attachment; the new one rides along.
    attachments: [],
    files: [{ attachment: Buffer.from(ENTRANCE_BANNER_B64, 'base64'), name: 'entrance-banner.jpg' }],
  };
  // Server is source of truth (stateless boot): scan pins + history
  // first; saved id is only a fallback cache.
  const pins = await ch.messages.fetchPins().catch(() => null);
  let msg = (pins?.items?.map(i => i.message) || [])
    .find(m => isOwnEntranceCard(m, ctx.client.user.id)) || null;
  if (!msg) {
    const hist = await ch.messages.fetch({ limit: 50 }).catch(() => null);
    msg = [...(hist?.values?.() || [])]
      .find(m => isOwnEntranceCard(m, ctx.client.user.id)) || null;
  }
  if (!msg && db.rules[guild.id])
    msg = await ch.messages.fetch(db.rules[guild.id]).catch(() => null);
  if (msg) {
    // Edit in place — never delete + repost.
    const edited = await msg.edit(payload).catch(() => null);
    if (!edited) {
      // Banner re-attach failed: keep the existing attachment and
      // still update the text and buttons in place.
      const keep = [...(msg.attachments?.values?.() || [])]
        .map(a => ({ id: a.id }));
      await msg.edit({ allowedMentions: { parse: [] },
        embeds: [ctx.embed('', ENTRANCE_TEXT,
          { author: false, color: ENTRANCE_EMBED_COLOR,
            image: msg.attachments?.first?.()?.url || undefined })],
        components: payload.components,
        ...(keep.length ? { attachments: keep } : {}),
      }).catch(() => {});
    }
    if (!msg.pinned) await msg.pin().catch(() => {});
  } else {
    msg = await ch.send(payload).catch(() => null);
    if (msg) await msg.pin().catch(() => {});
  }
  if (msg) { db.rules[guild.id] = msg.id; ctx.save(); }
  // Cleanup: only duplicate entrance/rules cards from the bot or an
  // old webhook. The tracked card itself is only ever edited, and
  // anything da or a member posted is never touched.
  const hist = await ch.messages.fetch({ limit: 50 }).catch(() => null);
  for (const m of hist?.values() ?? []) {
    if (msg && m.id === msg.id) continue;
    const e = m.embeds[0];
    if (isOwnEntranceCard(m, ctx.client.user.id) ||
        (m.webhookId && e && (LEGACY_TITLES.includes(e.title) ||
          /rules/i.test(e.title || ''))))
      await m.delete().catch(() => {});
  }
  return msg;
}
export default {
  name: 'rules',
  register(ctx) {
    ctx.client.once(Events.ClientReady, (c) => {
      setTimeout(async () => {
        const guild = c.guilds.cache.get(ctx.config.guildId);
        if (guild && ctx.isEnabled('rules'))
          await ensureEntrance(guild, ctx).catch(e => logger.error('entrance', 'entrance', e.message));
      }, 12_000);
    });
    ctx.client.on(Events.GuildCreate, (g) =>
      setTimeout(() => ensureEntrance(g, ctx).catch(() => {}), 12_000));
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
      // The entrance channel keeps the internal 'rules' key.
      const ch = guild ? ctx.channelOf(guild, key === 'entrance' ? 'rules' : key) : null;
      return ch ? `<#${ch.id}>` : `the ${key} channel`;
    };
    await interaction.deferReply({ flags: 64 });
    const isMap = interaction.customId === RULES_BUTTONS.map;
    const text = isMap ? serverMapText(mention, ctx.SEP)
      : guideText(mention, ctx.SEP);
    // Guide is over Discord's 4096-char embed limit with real
    // mentions — split it across embeds in the same reply.
    const chunks = splitEmbedText(text, ctx.SEP);
    // Discord caps ALL embeds in one message at 6000 chars total,
    // so extra chunks go as follow-ups, one embed per message.
    await interaction.editReply({ allowedMentions: { parse: [] },
      files: [{ attachment: infoCardPng({
        title: isMap ? 'server map' : 'guide',
        lines: cardTextLines(text) }),
        name: isMap ? 'server-map.png' : 'guide.png' }],
      embeds: [ctx.embed(isMap ? 'Server map' : 'Guide', chunks[0],
        { image: `attachment://${isMap ? 'server-map' : 'guide'}.png`, color: PANEL_COLORS.frame })],
    });
    for (const chunk of chunks.slice(1))
      await interaction.followUp({ allowedMentions: { parse: [] },
        flags: 64, embeds: [ctx.embed('', chunk, { author: false })] });
    return true;
  },
};
