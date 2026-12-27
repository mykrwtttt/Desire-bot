// Nothing server-specific is hardcoded. Only the token must come from the
// host env/secret. Everything else (channels, roles, settings) is set by
// the owner in Discord with /setup and saved to data/config.json; env vars
// below are optional first-boot seeds only. Channel/role "name" is just a
// fallback match until /setup picks the real one.
const env = (k, d = '') => process.env[k] || d;
const chan = (seedEnv, name) => ({ id: env(seedEnv), name });
const role = (seedEnv, name) => ({ id: env(seedEnv), name });
export const config = {
  token: env('DISCORD_TOKEN'),
  clientId: env('CLIENT_ID'), // empty = bot's own app id at runtime
  guildId: env('GUILD_ID'),   // empty = every guild the bot is in
  ownerId: env('OWNER_ID'),   // empty = guild owner is the owner
  channels: {
    cmds: chan('COMMAND_CHANNEL_ID', 'cmds'),
    logs: chan('LOG_CHANNEL_ID', 'logs'),
    lvl: chan('LEVEL_CHANNEL_ID', 'lvl'),
    help: chan('HELP_CHANNEL_ID', 'help'),
    learn: chan('LEARN_CHANNEL_ID', 'learn'),
    intro: chan('INTRO_CHANNEL_ID', 'intro'),
    pic: chan('PIC_CHANNEL_ID', 'pic'),
    welcome: chan('WELCOME_CHANNEL_ID', ''),
    lounge: chan('LOUNGE_CHANNEL_ID', 'lounge'),
    focus: chan('FOCUS_CHANNEL_ID', 'focus'),
    'ticket-category': chan('TICKET_CATEGORY_ID', ''),
  },
  roles: {
    member: role('ROLE_MEMBER_ID', 'member'),
    updates: role('ROLE_UPDATES_ID', 'updates'),
    supporter: role('ROLE_SUPPORTER_ID', 'supporter'),
    lvl5: role('ROLE_LVL5_ID', 'lvl 5'),
    lvl10: role('ROLE_LVL10_ID', 'lvl 10'),
    mod: role('ROLE_MOD_ID', 'mod'),
    admin: role('ROLE_ADMIN_ID', 'admin'),
  },
  xpExcludeIds: env('XP_EXCLUDE_CHANNEL_IDS').split(',').map(s => s.trim()).filter(Boolean),
  // Settings (all changeable via /setup value ...)
  automodDelete: env('AUTOMOD_DELETE') === 'true', // default: log only
  invite: env('INVITE_URL'),
  musicMaxQueue: Number(env('MUSIC_MAX_QUEUE', '100')) || 100,
  musicIdleLeaveSec: Number(env('MUSIC_IDLE_LEAVE_SEC', '120')) || 120,
  supporterHelpTarget: 50,
  supporterLearnTarget: 3,
  dailyXp: 25,
  xpCooldownSec: 60,
  stickyIntroText: '',
  stickyPicText: '',
  ytdlpPath: env('YTDLP_PATH'),
  disabledFeatures: env('DISABLE_FEATURES').split(',').map(s => s.trim()).filter(Boolean),
};
if (!config.token) { console.error('DISCORD_TOKEN env missing. Set it in the host env/secret.'); process.exit(1); }
