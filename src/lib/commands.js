// Plain JSON slash-command definitions (no discord.js import, so tests stay
// light). Handler for each name lives in src/modules/<feature>.js.
// Exactly 11 commands (da, 2026-12-31 simplification), slash only.
// Visibility permissions derive from lib/access.js so they can never drift
// from the handler-side gate in index.js.
import { COMMAND_ACCESS } from './access.js';
import { TIMEZONE_CHOICES } from './social.js';
const sub = (name, description, options) => ({ name, description, type: 1, ...(options ? { options } : {}) });
const userOpt = (required = true) => ({ name: 'user', description: 'User', type: 6, required });
const reasonOpt = { name: 'reason', description: 'Reason', type: 3, required: false, max_length: 500 };
export const COMMANDS = [
  // Member.
  { name: 'quest', description: "Today's quest list, built from your onboarding goals", options: [
    { name: 'timezone', description: 'Set your timezone once — quests and streaks follow it', type: 3, required: false,
      choices: TIMEZONE_CHOICES.map(([name, value]) => ({ name, value })) }] },
  { name: 'profile', description: 'Hunter card: rank, XP, streak', options: [
    { name: 'user', description: 'Whose profile to show', type: 6, required: false }] },
  { name: 'leaderboard', description: 'Top members by XP' },
  { name: 'streak', description: 'Progress streak (progress photo only)', options: [
    sub('show', 'Your streak', [{ name: 'user', description: 'Whose streak', type: 6, required: false }]),
    sub('leaderboard', 'Top streaks')] },
  { name: 'help', description: 'List of all commands' },
  { name: 'report', description: 'Open a private ticket / report', options: [
    { name: 'reason', description: 'What is it about?', type: 3, required: false, max_length: 500 }] },
  // Staff, merged.
  { name: 'warn', description: 'Staff only: warn a user, or show/clear warning history', options: [
    sub('give', 'Warn a user (they get a DM)', [userOpt(), reasonOpt]),
    sub('show', 'Show warning history', [userOpt()]),
    sub('clear', 'Clear all warnings for a user', [userOpt()])] },
  { name: 'ban', description: 'Staff only: ban or unban a user', options: [
    sub('ban', 'Ban a user', [userOpt(), reasonOpt,
      { name: 'delete-days', description: 'Days of messages to delete (0-7)', type: 4, required: false, min_value: 0, max_value: 7 }]),
    sub('unban', 'Unban a user (works if they are not in the server)', [userOpt(), reasonOpt])] },
  { name: 'timeout', description: 'Staff only: timeout a user or remove a timeout', options: [
    sub('set', 'Timeout a user (10m, 1h, 7d)', [userOpt(),
      { name: 'duration', description: '10m / 1h / 7d (max 28d)', type: 3, required: true },
      reasonOpt]),
    sub('remove', 'Remove a timeout', [userOpt()])] },
  // Admin + owner.
  { name: 'xp', description: 'Admin only: add, remove or set XP, or reset everyone', options: [
    sub('add', 'Add XP to a user', [userOpt(), { name: 'amount', description: 'XP amount', type: 4, required: true, min_value: 1, max_value: 1000000 }]),
    sub('remove', 'Remove XP from a user', [userOpt(), { name: 'amount', description: 'XP amount', type: 4, required: true, min_value: 1, max_value: 1000000 }]),
    sub('set', 'Set a user XP total', [userOpt(), { name: 'amount', description: 'XP total', type: 4, required: true, min_value: 0, max_value: 10000000 }]),
    sub('reset-all', 'Reset EVERYONE to 0 XP / Rank E (roles + nicknames sync)', [
      { name: 'confirm', description: 'Must be true — this resets every member', type: 5, required: true }])] },
  { name: 'quest-change', description: "Admin only: change a member's quest goals", options: [userOpt()] },
];

for (const c of COMMANDS) {
  const permission = COMMAND_ACCESS[c.name]?.permission;
  if (permission) c.default_member_permissions = permission;
}
