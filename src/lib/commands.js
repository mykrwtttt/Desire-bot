// Plain JSON slash-command definitions (no discord.js import, so tests stay
// light). Handler for each name lives in src/modules/<feature>.js.
const sub = (name, description, options) => ({ name, description, type: 1, ...(options ? { options } : {}) });
const choices = (arr) => arr.map(v => ({ name: v, value: v }));
const CHANNEL_KEYS = ['cmds','logs','mod-logs','join-logs','message-logs','voice-logs','bot-logs','report','lvl','help','resources','intro','progress','daily','bump','partner','chat','news','rules','welcome','lounge','focus','ticket-category'];
const ROLE_KEYS = ['member','updates','supporter','lvl5','lvl10','mod','admin','bump'];
const FEATURE_KEYS = ['welcome','logs','rules','streak','automod','supporter','levels','sticky','social','tickets','music','daily','moderation'];
const VALUE_KEYS = ['automod-delete','invite','owner-id','music-max-queue','music-idle-leave-sec','music-247','supporter-help','supporter-learn','daily-xp','xp-cooldown-sec','xp-min','xp-max','daily-hour','welcome-text','sticky-intro','sticky-progress','sticky-bump'];
const userOpt = (required = true) => ({ name: 'user', description: 'User', type: 6, required });
const reasonOpt = { name: 'reason', description: 'Reason', type: 3, required: false, max_length: 500 };
export const COMMANDS = [
  { name: 'ping', description: 'Check Desire bot is alive' },
  { name: 'help', description: 'List of all commands' },
  { name: 'commands', description: 'List of all commands' },
  { name: 'stats', description: 'Bot uptime, memory, CPU load, members' },
  { name: 'load', description: 'Bot uptime, memory, CPU load, members' },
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
  { name: 'play', description: 'Play music (YouTube link or song name, in lounge)', options: [
    { name: 'query', description: 'Song name or YouTube link', type: 3, required: true }] },
  { name: 'skip', description: 'Skip the current song' },
  { name: 'stop', description: 'Stop music and clear the queue' },
  { name: 'queue', description: 'Show the music queue' },
  { name: 'pause', description: 'Pause the music' },
  { name: 'resume', description: 'Resume the music' },
  { name: '247', description: 'Mod only: toggle 24/7 stay in lounge voice' },
  { name: 'volume', description: 'Music volume (0-150)', options: [
    { name: 'percent', description: 'Volume percent', type: 4, required: true, min_value: 0, max_value: 150 }] },
  { name: 'level', description: 'Show your level and XP', options: [{ name: 'user', description: 'Whose level to show', type: 6, required: false }] },
  { name: 'rank', description: 'Show rank card (level, XP, server position)', options: [{ name: 'user', description: 'Whose rank to show', type: 6, required: false }] },
  { name: 'leaderboard', description: 'Top members by XP' },
  { name: 'xp', description: 'Admin only: add, remove or set XP', options: [
    sub('add', 'Add XP to a user', [userOpt(), { name: 'amount', description: 'XP amount', type: 4, required: true, min_value: 1, max_value: 1000000 }]),
    sub('remove', 'Remove XP from a user', [userOpt(), { name: 'amount', description: 'XP amount', type: 4, required: true, min_value: 1, max_value: 1000000 }]),
    sub('set', 'Set a user XP total', [userOpt(), { name: 'amount', description: 'XP total', type: 4, required: true, min_value: 0, max_value: 10000000 }])] },
  { name: 'setlevel', description: 'Admin only: set a user level', options: [
    userOpt(), { name: 'level', description: 'Level (0-200)', type: 4, required: true, min_value: 0, max_value: 200 }] },
  { name: 'daily', description: 'Claim your daily check-in and grow your streak' },
  { name: 'buddy', description: 'Accountability buddy', options: [
    sub('set', 'Ask someone to be your buddy (they accept by setting you back)', [{ name: 'user', description: 'Your buddy', type: 6, required: true }]),
    sub('show', 'Show your current buddy'),
    sub('remove', 'Remove your buddy pairing')] },
  { name: 'report', description: 'Open a private ticket / report', options: [{ name: 'reason', description: 'What is it about?', type: 3, required: false, max_length: 500 }] },
  { name: 'ticket', description: 'Open a private ticket', options: [{ name: 'reason', description: 'What is it about?', type: 3, required: false, max_length: 500 }] },
  { name: 'streak', description: 'Progress streak (#progress daily posts)', options: [
    sub('show', 'Your streak', [{ name: 'user', description: 'Whose streak', type: 6, required: false }]),
    sub('leaderboard', 'Top streaks')] },
  { name: 'supporter', description: 'Show your supporter progress (help 50 + resources 3)' },
  { name: 'setup', description: 'Owner only: set channels, roles, values, features', options: [
    sub('show', 'Show current setup'),
    sub('channel', 'Set a channel', [
      { name: 'key', description: 'Which channel setting', type: 3, required: true, choices: choices(CHANNEL_KEYS) },
      { name: 'channel', description: 'Pick the channel', type: 7, required: true }]),
    sub('role', 'Set a role', [
      { name: 'key', description: 'Which role setting', type: 3, required: true, choices: choices(ROLE_KEYS) },
      { name: 'role', description: 'Pick the role', type: 8, required: true }]),
    sub('value', 'Set a value (true/false, number or text)', [
      { name: 'key', description: 'Which setting', type: 3, required: true, choices: choices(VALUE_KEYS) },
      { name: 'value', description: 'New value', type: 3, required: true }]),
    sub('feature', 'Turn a feature on/off', [
      { name: 'key', description: 'Feature', type: 3, required: true, choices: choices(FEATURE_KEYS) },
      { name: 'state', description: 'on or off', type: 3, required: true, choices: choices(['on','off']) }]),
    sub('xp-exclude', 'Exclude a channel from XP', [
      { name: 'channel', description: 'Channel', type: 7, required: true },
      { name: 'action', description: 'add or remove', type: 3, required: true, choices: choices(['add','remove']) }]),
    sub('clear-channel', 'Clear a channel setting (back to name match)', [
      { name: 'key', description: 'Channel key', type: 3, required: true, choices: choices(CHANNEL_KEYS) }]),
    sub('clear-role', 'Clear a role setting (back to name match)', [
      { name: 'key', description: 'Role key', type: 3, required: true, choices: choices(ROLE_KEYS) }])] },
  { name: 'music', description: 'Music in voice (YouTube)', options: [
    sub('play', 'Play a song (name, YouTube link or playlist)', [
      { name: 'query', description: 'Song name or YouTube link', type: 3, required: true }]),
    sub('join', 'Join your voice channel (or #lounge)'),
    sub('pause', 'Pause music'),
    sub('resume', 'Resume music'),
    sub('skip', 'Skip current song'),
    sub('queue', 'Show the queue'),
    sub('nowplaying', 'Show current song'),
    sub('loop', 'Loop mode', [{ name: 'mode', description: 'off / track / queue', type: 3, required: true,
      choices: [{ name: 'off', value: 'off' }, { name: 'track', value: 'track' }, { name: 'queue', value: 'queue' }] }]),
    sub('shuffle', 'Shuffle the queue'),
    sub('remove', 'Remove a queued song', [{ name: 'position', description: 'Position in queue (1 = next)', type: 4, required: true, min_value: 1 }]),
    sub('stop', 'Stop music and clear queue'),
    sub('volume', 'Volume (0-150)', [{ name: 'percent', description: 'Volume percent', type: 4, required: true, min_value: 0, max_value: 150 }]),
    sub('leave', 'Leave voice channel')] },
];

const PERMS = { purge:'8192', ban:'4', kick:'2', timeout:'1099511627776', untimeout:'1099511627776', warn:'1099511627776', slowmode:'16', lock:'16', unlock:'16', setup:'8', xp:'8', setlevel:'8', '247':'16' };
for (const c of COMMANDS) if (PERMS[c.name]) c.default_member_permissions = PERMS[c.name];
