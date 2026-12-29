// Welcome timing + saved-text cleanup (pure, testable without discord.js).
export const WELCOME_DELETE_MS = 30 * 60_000; // 30 minutes
// Saved welcome text may still carry removed lines; strip the tagline,
// the member-number line and the intro ask (the button covers intro).
export const cleanWelcomeText = (t) => (t || '')
  .replace(/\n*\s*A (?:real )?small,? real community[^\n]*(\n[^\n]*know each other[^\n]*)?/gi, '')
  .replace(/\n*\s*[^\n]*know each other[^\n]*/gi, '')
  .replace(/\n*\s*[^\n]*(?:you are member|member\s*#\d+|give us your intro|intro in\s*<#\d+>)[^\n]*/gi, '')
  .trim();
