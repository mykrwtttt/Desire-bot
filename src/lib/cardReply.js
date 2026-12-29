// Purple-frame card payload for command outputs (da, 2026-12-30):
// the embed keeps its title + full text (links clickable, text
// copyable) and gains the new-style card image, like /coins and
// /quest-list already do. Rendering failure falls back to the
// plain embed so a command never breaks over its picture.
// Identical cards render once and reuse the buffer — automod
// notices and repeated errors must never render in a burst.
import { infoCardPng, cardTextLines } from './playerCard.js';

const cache = new Map();
function cardBuffer(title, lines, footer) {
  const key = `${title}\n${lines.join('\n')}\n${footer}`;
  let buf = cache.get(key);
  if (!buf) {
    buf = infoCardPng({ title, lines, footer });
    if (cache.size >= 64) cache.delete(cache.keys().next().value);
    cache.set(key, buf);
  }
  return buf;
}

export function cardPayload(ctx, { title, desc = '', lines = null,
  footer = '', name = 'card.png', edit = false, ...rest } = {}) {
  let file = null;
  try {
    file = { attachment: cardBuffer(title,
      lines || cardTextLines(desc), footer), name };
  } catch { file = null; }
  return {
    allowedMentions: { parse: [] },
    ...rest,
    ...(edit ? { attachments: [] } : {}),
    embeds: [ctx.embed(title, desc,
      file ? { image: `attachment://${name}` } : {})],
    ...(file ? { files: [file] } : {}),
  };
}
