import { logger } from './lib/logger.js';
// Desire bot — hardcoded for Desire | Self Improvement (da's server).
// Migration to a new host = copy files + set DISCORD_TOKEN only.
// Env vars / /setup can still override, but nothing needs setting up.
const env = (k, d = '') => process.env[k] || d;
const chan = (seedEnv, name) => ({ id: env(seedEnv), name });
const role = (seedEnv, name) => ({ id: env(seedEnv), name });

export const TOPGG_VOTE_URL =
  'https://top.gg/discord/servers/924368700910927872';
export const BUMP_STICKY_TITLE = 'A small favour, only when you are free';
export const BUMP_STICKY_TEXT =
  'Desire is small right now, and it grows only because of people like you.\n\n' +
  '━━━━━━━━━━━━\n\n' +
  '🔔 Type /bump here — it takes two seconds. That is it.\n\n' +
  `⭐ Feeling extra kind? [Vote on Top.gg](${TOPGG_VOTE_URL}) — every member gets their own vote.\n\n` +
  '━━━━━━━━━━━━\n\n' +
  'No pressure, no daily duty. Just whenever you remember us. Thank you for being here. 🤍';

export const config = {
  token: env('DISCORD_TOKEN'),
  clientId: env('CLIENT_ID'), // empty = bot's own app id at runtime
  guildId: env('GUILD_ID', '1586045686862970973'),
  ownerId: env('OWNER_ID'),   // empty = guild owner is the owner
  channels: {
    cmds: chan('COMMAND_CHANNEL_ID', 'cmds'),
    'mod-logs': chan('MOD_LOG_CHANNEL_ID', 'mod-logs'),
    'join-logs': chan('JOIN_LOG_CHANNEL_ID', 'join-logs'),
    'message-logs': chan('MESSAGE_LOG_CHANNEL_ID', 'message-logs'),
    'voice-logs': chan('VOICE_LOG_CHANNEL_ID', 'voice-logs'),
    'bot-logs': chan('BOT_LOG_CHANNEL_ID', 'bot-logs'),
    transcripts: chan('TRANSCRIPTS_CHANNEL_ID', 'transcripts'),
    storage: chan('STORAGE_CHANNEL_ID', 'storage'),
    lvl: chan('LEVEL_CHANNEL_ID', 'lvl'),
    help: chan('HELP_CHANNEL_ID', 'help'),
    resources: chan('RESOURCES_CHANNEL_ID', 'resources'),
    intro: chan('INTRO_CHANNEL_ID', 'intro'),
    progress: chan('PROGRESS_CHANNEL_ID', 'progress'),
    advice: chan('ADVICE_CHANNEL_ID', 'advice'),
    promotion: chan('PROMOTION_CHANNEL_ID', 'promotion'),
    bump: chan('BUMP_CHANNEL_ID', 'bump'),
    partner: chan('PARTNER_CHANNEL_ID', 'partner'),
    chat: chan('CHAT_CHANNEL_ID', 'chat'),
    news: chan('NEWS_CHANNEL_ID', 'news'),
    // Internal key stays 'rules'; the channel itself is ﹒entrance.
    rules: chan('RULES_CHANNEL_ID', 'entrance'),
    welcome: chan('WELCOME_CHANNEL_ID', 'chat'),
    lounge: chan('LOUNGE_CHANNEL_ID', 'lounge'),
    focus: chan('FOCUS_CHANNEL_ID', 'focus'),
    quest: chan('QUEST_CHANNEL_ID', 'quest'),
    ranks: chan('RANKS_CHANNEL_ID', 'ranks'),
    guilds: chan('GUILDS_CHANNEL_ID', 'guilds'),
    'ticket-category': chan('TICKET_CATEGORY_ID', '《 tickets 》'),
  },
  roles: {
    member: role('ROLE_MEMBER_ID', 'member'),
    updates: role('ROLE_UPDATES_ID', 'updates'),
    supporter: role('ROLE_SUPPORTER_ID', 'supporter'),
    lvl5: role('ROLE_LVL5_ID', 'lvl 5'),
    lvl10: role('ROLE_LVL10_ID', 'lvl 10'),
    mod: role('ROLE_MOD_ID', 'mod'),
    admin: role('ROLE_ADMIN_ID', 'admin'),
    bump: role('ROLE_BUMP_ID', 'bump'),
    'help-helper': role('ROLE_HELP_HELPER_ID', 'help helper'),
    'resources-helper': role('ROLE_RESOURCES_HELPER_ID', 'resources helper'),
    'partner-helper': role('ROLE_PARTNER_HELPER_ID', 'partner helper'),
    'looking-partner': role('ROLE_LOOKING_PARTNER_ID', 'looking for partner'),
  },
  xpExcludeIds: env('XP_EXCLUDE_CHANNEL_IDS').split(',').map(s => s.trim()).filter(Boolean),
  automodDelete: env('AUTOMOD_DELETE') === 'true', // default: log only
  invite: env('INVITE_URL', 'https://discord.gg/ZUUQAH487w'),
  musicMaxQueue: Number(env('MUSIC_MAX_QUEUE', '100')) || 100,
  music247: env('MUSIC_247') === 'true',
  musicIdleLeaveSec: Number(env('MUSIC_IDLE_LEAVE_SEC', '120')) || 120,
  supporterHelpTarget: 50,
  supporterLearnTarget: 3,
  xpCooldownSec: 60,
  xpMin: 15,
  xpMax: 25,
  welcomeText: '',
  stickyIntroText: env('STICKY_INTRO_TEXT'),
  stickyProgressText: env('STICKY_PROGRESS_TEXT'),
  stickyBumpTitle: BUMP_STICKY_TITLE,
  stickyBumpText: BUMP_STICKY_TEXT,
  disabledFeatures: env('DISABLE_FEATURES').split(',').map(s => s.trim()).filter(Boolean),
};
// Importing config must never exit: tests and tooling import modules that
// read these constants without a token. Only the bot entrypoint requires it.
export function requireToken() {
  if (!config.token) {
    logger.error('bot', 'DISCORD_TOKEN env missing. Set it in the host env/secret.');
    process.exit(1);
  }
  return config.token;
}
