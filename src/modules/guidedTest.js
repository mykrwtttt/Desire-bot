// /test guided (da, 2026-12-29): staff-only step-by-step simulation of
// the guided game flow — join notification to guild — with Next / Back /
// Restart / Stop buttons. Ephemeral preview only: it reads no store and
// writes nothing, so real XP/coins/streak/rank/guild stay untouched.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { GUIDED_STEPS, clampStep, nextStep, stepText } from '../lib/guidedTest.js';
import { welcomeBannerFile, WELCOME_BANNER_URL } from '../lib/welcomeBanner.js';
import { cardPayload } from '../lib/cardReply.js';
import { infoCardPng, cardTextLines } from '../lib/playerCard.js';

const NO_PING = { parse: [] };
const sessions = new Map(); // userId -> step index

function controlRow(step) {
  const btn = (id, label, style = ButtonStyle.Secondary, disabled = false) =>
    new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style).setDisabled(disabled);
  return new ActionRowBuilder().addComponents(
    btn('test:back', 'Back', ButtonStyle.Secondary, step === 0),
    btn('test:next', step === GUIDED_STEPS.length - 1 ? 'Done' : 'Next',
      ButtonStyle.Primary, step === GUIDED_STEPS.length - 1),
    btn('test:restart', 'Restart'),
    btn('test:stop', 'Stop', ButtonStyle.Danger));
}

function stepPayload(ctx, step) {
  const i = clampStep(step);
  const t = stepText(i);
  const files = [];
  const opts = {};
  // Step 1 shows the real welcome banner the new user would see.
  if (GUIDED_STEPS[i].id === 'join') {
    files.push(welcomeBannerFile());
    opts.image = WELCOME_BANNER_URL;
  }
  if (!opts.image) {
    files.push({ attachment: infoCardPng({ title: t.title,
      lines: cardTextLines(t.description) }), name: 'test-step.png' });
    opts.image = 'attachment://test-step.png';
  }
  const embed = ctx.embed(t.title, t.description, opts);
  embed.setFooter({ text: t.footer });
  return { embeds: [embed], files, attachments: [],
    components: [controlRow(i)], allowedMentions: NO_PING };
}

export default {
  name: 'guidedTest',
  commands: ['test'],
  register() {},
  async onCommand(interaction, ctx) {
    if (interaction.options.getSubcommand?.() !== 'guided')
      return interaction.reply(cardPayload(ctx, { flags: 64,
        title: 'test', desc: 'Use /test guided.' }));
    sessions.set(interaction.user.id, 0);
    return interaction.reply({ flags: 64, ...stepPayload(ctx, 0) });
  },
  async onButton(interaction, ctx) {
    if (!interaction.customId.startsWith('test:')) return false;
    if (!ctx.canUse('test', interaction.member)) {
      await interaction.reply(cardPayload(ctx, { flags: 64,
        title: 'staff only', desc: 'Staff only.' })).catch(() => {});
      return true;
    }
    const action = interaction.customId.slice('test:'.length);
    const current = sessions.get(interaction.user.id) ?? 0;
    const step = nextStep(current, action);
    if (step < 0) {
      sessions.delete(interaction.user.id);
      await interaction.update({ content: 'Test closed. Nothing was saved.',
        embeds: [], files: [], components: [], allowedMentions: NO_PING });
      return true;
    }
    sessions.set(interaction.user.id, step);
    await interaction.update(stepPayload(ctx, step));
    return true;
  },
};
