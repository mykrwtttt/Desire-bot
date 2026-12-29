import { translateToEnglish, buildTranslateEmbed } from '../lib/translate.js';
import { cardPayload } from '../lib/cardReply.js';
import { infoCardPng, cardTextLines } from '../lib/playerCard.js';

// On-demand translation only (da decision 2026-12-28): no auto-translate,
// no deleting/reposting members' messages through a webhook — that broke
// profile clicks, replies and edit ownership. Members ask explicitly:
//   /translate text:<anything>          (any channel)
//   right-click a message -> Apps -> Translate to English
// The reply is ephemeral (only the asker sees it), so chat stays clean
// and the original message/profile/reply chain is never touched.
let translator = translateToEnglish;
export const _setTranslatorForTest = (fn) => { translator = fn || translateToEnglish; };

export const TRANSLATE_CONTEXT_NAME = 'Translate to English';

export default {
  name: 'translate',
  commands: ['translate', TRANSLATE_CONTEXT_NAME],
  async onCommand(interaction, ctx) {
    const target = interaction.targetMessage || null; // message context menu
    const text = String(
      target ? (target.content || '') : (interaction.options?.getString?.('text') || ''),
    ).trim();
    if (!text) {
      return interaction.reply(cardPayload(ctx, { flags: 64,
        title: 'translation',
        desc: target
          ? 'That message has no text to translate (attachment or embed only).'
          : 'Give me some text to translate.' }));
    }
    await interaction.deferReply({ flags: 64 });
    const translation = await translator(text).catch(() => null);
    const embed = buildTranslateEmbed(text, translation, {
      authorName: target?.author?.username || null,
      url: target?.url || null,
    });
    // ctx.embed carries the Desire author + logo; fields/footer from lib.
    return interaction.editReply({
      files: [{ attachment: infoCardPng({ title: embed.title,
        lines: cardTextLines(embed.description) }),
        name: 'translation.png' }],
      embeds: [ctx.embed(embed.title, embed.description, {
        fields: embed.fields, footer: embed.footer.text,
        image: 'attachment://translation.png',
      })],
      components: ctx.buttons && target?.url
        ? ctx.buttons([{ kind: 'link', label: 'Jump to message', url: target.url }]) : [],
      allowedMentions: { parse: [] }, // quoted mentions must never ping
    });
  },
};
