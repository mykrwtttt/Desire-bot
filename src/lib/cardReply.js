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
  const key = JSON.stringify([title, lines, footer]);
  let buf = cache.get(key);
  if (!buf) {
    buf = infoCardPng({ title, lines, footer });
    if (cache.size >= 16) cache.delete(cache.keys().next().value); // ~11MB cap
    cache.set(key, buf);
  }
  return buf;
}

export function cardPayload(ctx, { title, desc = '', lines = null,
  footer = '', name = 'card.png', edit = false, ...rest } = {}) {
  let file = null;
  const allLines = lines || cardTextLines(desc, 99);
  try {
    file = { attachment: cardBuffer(title, allLines.slice(0, 6),
      footer || (allLines.length > 6
        ? 'Full text is in the message above' : '')), name };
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
