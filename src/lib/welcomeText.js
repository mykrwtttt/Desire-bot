// Welcome timing + saved-text cleanup (pure, testable without discord.js).
export const WELCOME_DELETE_MS = 30 * 60_000; // 30 minutes
// Saved welcome text may still carry the removed tagline; strip it.
export const cleanWelcomeText = (t) => (t || '')
  .replace(/\n*\s*A (?:real )?small,? real community[^\n]*(\n[^\n]*know each other[^\n]*)?/gi, '')
  .replace(/\n*\s*[^\n]*know each other[^\n]*/gi, '')
  .trim();
