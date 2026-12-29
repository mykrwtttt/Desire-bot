// Mimu-style embed builder (da, 2026-12-29): staff run
// /embed type:welcome|leave|greet and edit the message with a private
// live preview — text form, colour, image upload/link, link buttons,
// send test, save, reset. Saved templates are used automatically by
// welcome.js (welcome/leave) and here (greet, first chat message).
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder,
  TextInputBuilder, TextInputStyle,
} from 'discord.js';
import {
  EMBED_TYPES, COLOUR_PRESETS, cleanTemplate, defaultTemplate,
  savedTemplate, saveTemplate, resetTemplate, renderTemplate,
  parseColour, cleanImage, cleanButtons, isImageUpload,
} from '../lib/embedBuilder.js';
import { welcomeBannerFile, WELCOME_BANNER_URL } from '../lib/welcomeBanner.js';
import { cardPayload } from '../lib/cardReply.js';
import { infoCardPng } from '../lib/playerCard.js';

const NO_PING = { parse: [] };
const sessions = new Map(); // userId -> { type, draft, channelId, interaction, awaitingUploadUntil }

// Build the exact message members will see from a template.
export function templatePayload(ctx, type, template, vars, member) {
  const t = renderTemplate(cleanTemplate(type, template), vars);
  const files = [];
  const resolve = (img) => {
    if (!img) return undefined;
    if (img === 'banner') { files.push(welcomeBannerFile()); return WELCOME_BANNER_URL; }
    if (img === 'avatar') return member?.user?.displayAvatarURL?.() || undefined;
    return img;
  };
  const embed = ctx.embed(t.title || 'Desire', t.description || ' ', {
    color: t.color, author: t.author || 'Desire',
    image: resolve(t.image), thumbnail: resolve(t.thumbnail),
  });
  if (t.author) embed.setAuthor({ name: t.author });
  if (t.footer) embed.setFooter({ text: t.footer });
  let buttons = t.buttons.map(b => ({ kind: 'link', label: b.label, url: b.url }));
  return { embeds: [embed], files, components: ctx.buttons(buttons), allowedMentions: NO_PING };
}

const varsFor = (ctx, member) => ({
  user: member ? `<@${member.id}>` : '{user}',
  username: member?.user?.username || '{username}',
  server: member?.guild?.name || 'Desire',
  count: member?.guild?.memberCount ?? 0,
  streak: ctx.getDb().users?.[member?.id]?.streak ?? 0,
});

function controlRows() {
  const btn = (id, label, style = ButtonStyle.Secondary) =>
    new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
  return [
    new ActionRowBuilder().addComponents(
      btn('embed:edit', 'Edit text'), btn('embed:colour', 'Colour'),
      btn('embed:image', 'Image link'), btn('embed:upload', 'Upload image'),
      btn('embed:buttons', 'Buttons')),
    new ActionRowBuilder().addComponents(
      btn('embed:preview', 'Preview'), btn('embed:test', 'Send test'),
      btn('embed:save', 'Save', ButtonStyle.Success),
      btn('embed:reset', 'Reset', ButtonStyle.Danger)),
  ];
}

function previewPayload(ctx, session, member, note) {
  const payload = templatePayload(ctx, session.type, session.draft, varsFor(ctx, member), member);
  // Purple builder card on top; the template preview below it is
  // exactly what members will see, untouched.
  return {
    content: `Embed builder — **${session.type}** (only you see this). ` +
      'Placeholders: {user} {username} {server} {count} {streak}.' +
      (note ? `\n${note}` : ''),
    ...payload,
    attachments: [],
    files: [{ attachment: infoCardPng({ title: 'embed builder',
      lines: [session.type, note || 'Edit, preview, then save.'] }),
      name: 'embed-builder.png' }, ...payload.files],
    embeds: [ctx.embed('', '', { author: false,
      image: 'attachment://embed-builder.png' }), ...payload.embeds],
    components: [...payload.components, ...controlRows()],
  };
}

const field = (id, label, value, style = TextInputStyle.Short, max = 256) =>
  new ActionRowBuilder().addComponents(new TextInputBuilder()
    .setCustomId(id).setLabel(label).setStyle(style)
    .setMaxLength(max).setRequired(false).setValue(String(value ?? '').slice(0, max)));

function modal(kind, session) {
  const d = session.draft;
  const m = new ModalBuilder().setCustomId(`embed:modal:${kind}`);
  if (kind === 'text') return m.setTitle(`Edit ${session.type} text`).addComponents(
    field('title', 'Title', d.title),
    field('description', 'Description', d.description, TextInputStyle.Paragraph, 4000),
    field('footer', 'Footer', d.footer, TextInputStyle.Short, 2048),
    field('author', 'Author name', d.author));
  if (kind === 'colour') return m.setTitle('Colour').addComponents(
    field('colour', `Preset (${Object.keys(COLOUR_PRESETS).join(', ')}) or hex`,
      '#' + d.color.toString(16).padStart(6, '0')));
  if (kind === 'image') return m.setTitle('Image').addComponents(
    field('image', 'Big image link (banner / none / link)', d.image, TextInputStyle.Short, 1000),
    field('thumbnail', 'Thumbnail (avatar / none / link)', d.thumbnail, TextInputStyle.Short, 1000));
  return m.setTitle('Link buttons (max 2)').addComponents(
    field('label1', 'Button 1 label', d.buttons[0]?.label),
    field('url1', 'Button 1 link', d.buttons[0]?.url, TextInputStyle.Short, 1000),
    field('label2', 'Button 2 label', d.buttons[1]?.label),
    field('url2', 'Button 2 link', d.buttons[1]?.url, TextInputStyle.Short, 1000));
}

export default {
  name: 'embedBuilder',
  commands: ['embed'],
  register() {},
  async onCommand(interaction, ctx) {
    const type = interaction.options.getString('type', true);
    if (!EMBED_TYPES.includes(type))
      return interaction.reply(cardPayload(ctx, { flags: 64,
        title: 'embed', desc: 'Pick welcome, leave or greet.' }));
    const session = {
      type, channelId: interaction.channel.id, interaction,
      draft: savedTemplate(ctx.getDb(), type) || defaultTemplate(type),
      awaitingUploadUntil: 0,
    };
    sessions.set(interaction.user.id, session);
    return interaction.reply({ flags: 64,
      ...previewPayload(ctx, session, interaction.member) });
  },
  async onButton(interaction, ctx) {
    if (!interaction.customId.startsWith('embed:')) return false;
    if (!ctx.canUse('embed', interaction.member)) {
      await interaction.reply(cardPayload(ctx, { flags: 64,
        title: 'staff only', desc: 'Staff only.' })).catch(() => {});
      return true;
    }
    const session = sessions.get(interaction.user.id);
    if (!session) {
      await interaction.reply(cardPayload(ctx, { flags: 64,
        title: 'embed builder',
        desc: 'This builder session ended. Run /embed again.' }))
        .catch(() => {});
      return true;
    }
    session.interaction = interaction;
    const action = interaction.customId.slice('embed:'.length);
    if (['edit', 'colour', 'image', 'buttons'].includes(action)) {
      await interaction.showModal(modal(action === 'edit' ? 'text' : action, session));
      return true;
    }
    if (action === 'upload') {
      session.awaitingUploadUntil = Date.now() + 120_000;
      await interaction.update(previewPayload(ctx, session, interaction.member,
        'Now send one image in this channel within 2 minutes. It becomes the big image.'));
      return true;
    }
    if (action === 'preview') {
      await interaction.update(previewPayload(ctx, session, interaction.member));
      return true;
    }
    if (action === 'test') {
      const payload = templatePayload(ctx, session.type, session.draft,
        varsFor(ctx, interaction.member), interaction.member);
      await interaction.channel.send({ content: `[test] ${session.type}`, ...payload })
        .catch(() => null);
      await interaction.update(previewPayload(ctx, session, interaction.member,
        'Test sent in this channel.'));
      return true;
    }
    if (action === 'save') {
      session.draft = saveTemplate(ctx.getDb(), session.type, session.draft);
      ctx.save();
      await ctx.log(interaction.guild, 'embed template saved',
        `» **Type:** ${session.type}\n\n» **By:** ${interaction.user.tag}`, 'bot');
      await interaction.update(previewPayload(ctx, session, interaction.member,
        'Saved. This version is now used automatically.'));
      return true;
    }
    if (action === 'reset') {
      resetTemplate(ctx.getDb(), session.type);
      ctx.save();
      session.draft = defaultTemplate(session.type);
      await interaction.update(previewPayload(ctx, session, interaction.member,
        'Reset to the default template.'));
      return true;
    }
    return false;
  },
  async onModal(interaction, ctx) {
    if (!interaction.customId.startsWith('embed:modal:')) return false;
    if (!ctx.canUse('embed', interaction.member)) {
      await interaction.reply(cardPayload(ctx, { flags: 64,
        title: 'staff only', desc: 'Staff only.' })).catch(() => {});
      return true;
    }
    const session = sessions.get(interaction.user.id);
    if (!session) {
      await interaction.reply(cardPayload(ctx, { flags: 64,
        title: 'embed builder',
        desc: 'This builder session ended. Run /embed again.' }))
        .catch(() => {});
      return true;
    }
    session.interaction = interaction;
    const get = (id) => interaction.fields.getTextInputValue(id);
    const kind = interaction.customId.slice('embed:modal:'.length);
    let note = 'Preview updated.';
    if (kind === 'text') session.draft = cleanTemplate(session.type, { ...session.draft,
      title: get('title'), description: get('description'),
      footer: get('footer'), author: get('author') });
    else if (kind === 'colour') {
      const color = parseColour(get('colour'));
      if (color == null) note = 'That colour was not understood. Use a preset name or hex like #2b6cb0.';
      else session.draft = { ...session.draft, color };
    } else if (kind === 'image') session.draft = { ...session.draft,
      image: cleanImage(get('image')), thumbnail: cleanImage(get('thumbnail')) };
    else if (kind === 'buttons') session.draft = { ...session.draft, buttons: cleanButtons([
      { label: get('label1'), url: get('url1') },
      { label: get('label2'), url: get('url2') }]) };
    // Modal submit from an ephemeral preview: update that same message.
    if (interaction.isFromMessage?.()) {
      await interaction.update(previewPayload(ctx, session, interaction.member, note));
    } else {
      await interaction.reply({ flags: 64,
        ...previewPayload(ctx, session, interaction.member, note) });
    }
    return true;
  },
  async onMessage(msg, ctx) {
    // Image upload for an open builder session (staff, same channel).
    const session = sessions.get(msg.author.id);
    if (session && session.awaitingUploadUntil > Date.now() &&
        msg.channel.id === session.channelId && msg.attachments.size) {
      const att = [...msg.attachments.values()][0];
      if (isImageUpload(att) && ctx.canUse('embed', msg.member)) {
        session.awaitingUploadUntil = 0;
        session.draft = { ...session.draft, image: att.url };
        await msg.react('✅').catch(() => {});
        await session.interaction?.editReply(
          previewPayload(ctx, session, msg.member, 'Image set from your upload. Press Save to keep it.'))
          .catch(() => {});
        return false; // consumed
      }
    }
    // Greet: saved greet template, member's first chat message, joined
    // recently (so old members never get a surprise greet after restart).
    const greet = savedTemplate(ctx.getDb(), 'greet');
    if (!greet || msg.author.bot || !msg.member) return;
    const chat = ctx.channelOf(msg.guild, 'chat');
    if (!chat || msg.channel.id !== chat.id) return;
    const joined = msg.member.joinedTimestamp || 0;
    if (!joined || Date.now() - joined > 48 * 3600_000) return;
    const db = ctx.getDb();
    db.greeted ??= [];
    if (db.greeted.includes(msg.author.id)) return;
    db.greeted = [...db.greeted.slice(-499), msg.author.id];
    ctx.save();
    const payload = templatePayload(ctx, 'greet', greet, varsFor(ctx, msg.member), msg.member);
    await msg.channel.send({ content: `${msg.member}`, ...payload,
      allowedMentions: { parse: [], users: [msg.author.id] } }).catch(() => null);
  },
};
