// Shared Desire look: dark embed, Desire author + logo, spacing, no ugly
// bot footer. Pure helpers (no discord.js) so tests stay light.
export const SEP = '━'.repeat(20);
export const EMBED_COLOR = 0x232428;
export const FOOTER = 'Desire · keep going';
export const AUTHOR = 'Desire';
// Text progress bar, e.g. progressBar(3,10) -> '▰▰▰▱▱▱▱▱▱▱'
export function progressBar(done, total, width = 12) {
  if (!total || total <= 0) return '▱'.repeat(width);
  const filled = Math.max(0, Math.min(width, Math.round((done / total) * width)));
  return '▰'.repeat(filled) + '▱'.repeat(width - filled);
}
export const pct = (done, total) => total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
