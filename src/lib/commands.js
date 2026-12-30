// Plain JSON slash-command definitions (no discord.js import, so tests stay
// light). Handler for each name lives in src/modules/<feature>.js.
// Visibility permissions derive from lib/access.js so they can never drift
// from the handler-side gate in index.js.
import { COMMAND_ACCESS } from './access.js';
const sub = (name, description, options) => ({ name, description, type: 1, ...(options ? { options } : {}) });
const userOpt = (required = true) => ({ name: 'user', description: 'User', type: 6, required });
const reasonOpt = { name: 'reason', description: 'Reason', type: 3, required: false, max_length: 500 };
export const COMMANDS = [
  { name: 'ping', description: 'Check Desire bot is alive' },
  { name: 'help', description: 'List of all commands' },
  { name: 'stats', description: 'Your level, XP, coins, streak and quests done' },
  { name: 'purge', description: 'Mod only: clear messages (max 1000)', options: [
    { name: 'amount', description: 'How many messages (1-1000)', type: 4, required: true, min_value: 1, max_value: 1000 },
    userOpt(false),
    { name: 'bots', description: 'Bot messages only', type: 5, required: false }] },
  { name: 'ban', description: 'Mod only: ban a user', options: [
    userOpt(), reasonOpt,
    { name: 'delete-days', description: 'Days of messages to delete (0-7)', type: 4, required: false, min_value: 0, max_value: 7 }] },
  { name: 'kick', description: 'Mod only: kick a user', options: [userOpt(), reasonOpt] },
  { name: 'timeout', description: 'Mod only: timeout a user (10m, 1h, 7d)', options: [
    userOpt(),
    { name: 'duration', description: '10m / 1h / 7d (max 28d)', type: 3, required: true },
    reasonOpt] },
  { name: 'untimeout', description: 'Mod only: remove a timeout', options: [userOpt()] },
  { name: 'warn', description: 'Mod only: warn a user', options: [userOpt(), reasonOpt] },
  { name: 'slowmode', description: 'Mod only: set slowmode for this channel (seconds, 0 = off)', options: [
    { name: 'seconds', description: 'Seconds (0-21600)', type: 4, required: true, min_value: 0, max_value: 21600 }] },
  { name: 'lock', description: 'Mod only: lock this channel' },
  { name: 'unlock', description: 'Mod only: unlock this channel' },
  { name: 'play', description: 'Play music from YouTube (song name or link, in lounge)', options: [
    { name: 'query', description: 'Song name (pick a suggestion) or YouTube link', type: 3, required: true, autocomplete: true }] },
  { name: 'skip', description: 'Skip the current song' },
  { name: 'stop', description: 'Stop music and clear the queue' },
  { name: 'queue', description: 'Show the music queue' },
  { name: 'pause', description: 'Pause the music' },
  { name: 'resume', description: 'Resume the music' },
  { name: '247', description: 'Mod only: toggle 24/7 stay in lounge voice' },
  { name: 'volume', description: 'Music volume (0-150)', options: [
    { name: 'percent', description: 'Volume percent', type: 4, required: true, min_value: 0, max_value: 150 }] },
  { name: 'profile', description: 'Hunter card: rank, level, streak, coins, guild', options: [
    sub('show', 'Show a hunter card', [{ name: 'user', description: 'Whose profile to show', type: 6, required: false }]),
    sub('edit', 'Edit the card perks you bought')] },
  { name: 'leaderboard', description: 'Top members by XP' },
  { name: 'xp', description: 'Admin only: add, remove or set XP', options: [
    sub('add', 'Add XP to a user', [userOpt(), { name: 'amount', description: 'XP amount', type: 4, required: true, min_value: 1, max_value: 1000000 }]),
    sub('remove', 'Remove XP from a user', [userOpt(), { name: 'amount', description: 'XP amount', type: 4, required: true, min_value: 1, max_value: 1000000 }]),
    sub('set', 'Set a user XP total', [userOpt(), { name: 'amount', description: 'XP total', type: 4, required: true, min_value: 0, max_value: 10000000 }])] },
  { name: 'setlevel', description: 'Admin only: set a user level', options: [
    userOpt(), { name: 'level', description: 'Level (0-200)', type: 4, required: true, min_value: 0, max_value: 200 }] },
  { name: 'level', description: 'Admin only: level set/add/remove/reset/reset-all/test', options: [
    sub('set', 'Set a user level (roles + nickname sync)', [userOpt(),
      { name: 'level', description: 'Level (0-200)', type: 4, required: true, min_value: 0, max_value: 200 }]),
    sub('add', 'Add levels to a user (roles + nickname sync)', [userOpt(),
      { name: 'levels', description: 'Levels to add (1-200)', type: 4, required: true, min_value: 1, max_value: 200 }]),
    sub('remove', 'Remove levels from a user (roles + nickname sync)', [userOpt(),
      { name: 'levels', description: 'Levels to remove (1-200)', type: 4, required: true, min_value: 1, max_value: 200 }]),
    sub('reset', 'Reset one user to level 0 / Rank E', [userOpt()]),
    sub('reset-all', 'Reset EVERYONE to level 0 / Rank E (roles + nicknames sync)', [
      { name: 'confirm', description: 'Must be true — this resets every member', type: 5, required: true }]),
    sub('test', 'Test the rank-up card (no XP/role change)', [
      { name: 'user', description: 'Whose card to test (default: you)', type: 6, required: false },
      { name: 'rank', description: 'Rank to show (default: next rank)', type: 3, required: false,
        choices: ['E','D','C','B','A','S','SS'].map(r => ({ name: `Rank ${r}`, value: r })) },
      { name: 'post', description: 'Post it in the ranks channel like a real rank-up', type: 5, required: false }])] },
  { name: 'partner', description: 'Looking for a partner role on/off', options: [
    sub('looking', 'Get the looking-for-partner role'),
    sub('found', 'Partner found / no longer looking: role off, partner posts closed')] },
  { name: 'report', description: 'Open a private ticket / report', options: [{ name: 'reason', description: 'What is it about?', type: 3, required: false, max_length: 500 }] },
  { name: 'streak', description: 'Progress streak (photo in #progress only)', options: [
    sub('show', 'Your streak', [{ name: 'user', description: 'Whose streak', type: 6, required: false }]),
    sub('leaderboard', 'Top streaks')] },
  { name: 'supporter', description: 'Show your supporter progress (help 50 + resources 3)' },
  { name: 'nowplaying', description: 'Show the current song' },
  { name: 'loop', description: 'Loop mode: off, track or queue', options: [
    { name: 'mode', description: 'off / track / queue', type: 3, required: true,
      choices: [{ name: 'off', value: 'off' }, { name: 'track', value: 'track' }, { name: 'queue', value: 'queue' }] }] },
  { name: 'shuffle', description: 'Shuffle the music queue' },
  { name: 'translate', description: 'Translate text to English (only you see the result)', options: [
    { name: 'text', description: 'Text to translate', type: 3, required: true, max_length: 1000 }] },
  // Message context menu: right-click / long-press a message -> Apps.
  { name: 'Translate to English', type: 3 },
  { name: 'warnings', description: 'Staff only: show or clear a user warning history', options: [
    sub('show', 'Show warning history', [userOpt()]),
    sub('clear', 'Clear all warnings for a user', [userOpt()])] },
  { name: 'embed', description: 'Staff only: edit welcome, leave or greet embed with preview', options: [
    { name: 'type', description: 'Which message to edit', type: 3, required: true,
      choices: [{ name: 'welcome', value: 'welcome' }, { name: 'leave', value: 'leave' },
        { name: 'greet', value: 'greet' }] }] },
  { name: 'quest', description: 'Today\'s quest list (first time: pick your goals)' },
  { name: 'quest-list', description: 'Quest options: pick your goals (more goals, more tasks)' },
  // Separate command, not /quest test: a subcommand would remove plain
  // /quest for members, and this stays hidden from non-admins.
  { name: 'quest-test', description: 'Admin only: preview the quest card (no XP/coins, no quest change)' },
  { name: 'coins', description: 'Coins: earn from quest, bump, vote; spend on card perks', options: [
    sub('balance', 'Your coins'),
    sub('shop', 'Card perks you can buy'),
    sub('buy', 'Buy a card perk', [
      { name: 'perk', description: 'Perk', type: 3, required: true,
        choices: ['bio','title','colour','ring','photo','prestige'].map(g => ({ name: g, value: g })) },
      { name: 'value', description: 'Your text / hex colour / https photo link (not needed for prestige)', type: 3, required: false, max_length: 500 }])] },
  { name: 'guild', description: 'Guilds: group with friends, level up together', options: [
    sub('create', 'Make your guild', [{ name: 'name', description: 'Guild name', type: 3, required: true, max_length: 24 }]),
    sub('join', 'Join a guild', [{ name: 'name', description: 'Guild name', type: 3, required: true, max_length: 24 }]),
    sub('leave', 'Leave your guild'),
    sub('info', 'Your guild card'),
    sub('members', 'List your guild members'),
    sub('invite', 'Invite a friend to your guild', [userOpt()]),
    sub('top', 'Guild leaderboard'),
    sub('rename', 'Leader: rename your guild', [{ name: 'name', description: 'New guild name', type: 3, required: true, max_length: 24 }]),
    sub('kick', 'Leader: remove a member', [userOpt()]),
    sub('transfer', 'Leader: hand leadership to a member', [userOpt()]),
    sub('delete', 'Leader: delete your guild')] },
  { name: 'announce', description: 'Staff only: post an announcement', options: [
    { name: 'message', description: 'Announcement text (markdown links work)', type: 3, required: true, max_length: 2000 },
    { name: 'channel', description: 'Channel to post in (default: #news)', type: 7, required: false, channel_types: [0, 5] },
    { name: 'ping', description: 'Who to ping (default: none)', type: 3, required: false,
      choices: [{ name: 'none', value: 'none' }, { name: 'updates', value: 'updates' }] }] },
];

for (const c of COMMANDS) {
  const permission = COMMAND_ACCESS[c.name]?.permission;
  if (permission) c.default_member_permissions = permission;
}
