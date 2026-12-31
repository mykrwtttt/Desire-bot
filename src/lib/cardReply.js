// Embed-only reply payload (da, 2026-12-30 format audit): one
// format per message, never both. Notices, errors, help, lists
// and anything with links/buttons/long text stay a plain embed —
// no designed photo card repeating the same words underneath
// (da's example: /help keeps the embed, the help photo goes).
// Photo cards are only for the game surfaces that are the card
// itself: profile, quest, quest options, coins, shop, streak,
// welcome, rank-up, stickies (standalone attachments there).
// Name kept as cardPayload so every caller stays untouched.
// edit=true clears any old photo attachment when a message that
// used to carry one is edited into this embed.
export function cardPayload(ctx, { title, desc = '', edit = false,
  lines = null, footer = '', name = 'card.png', ...rest } = {}) {
  return {
    allowedMentions: { parse: [] },
    ...rest,
    ...(edit ? { attachments: [] } : {}),
    embeds: [ctx.embed(title, desc)],
  };
}
