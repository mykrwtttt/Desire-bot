// Slash-command registration for Desire (guild hardcoded; bot also does
// this on startup). Usage: DISCORD_TOKEN=... node scripts/register-commands.mjs
import { REST, Routes } from 'discord.js';
import { COMMANDS } from '../src/lib/commands.js';
import { logger } from '../src/lib/logger.js';
const token = process.env.DISCORD_TOKEN;
const guildId = process.env.GUILD_ID || '1586045686862970973';
const clientId = process.env.CLIENT_ID ||
  Buffer.from((token || '').split('.')[0], 'base64').toString('utf8');
if (!token || !/^\d+$/.test(clientId)) {
  logger.error('bot', 'DISCORD_TOKEN missing/invalid');
  process.exit(1);
}
const rest = new REST().setToken(token);
await rest.put(Routes.applicationGuildCommands(clientId, guildId), { body: COMMANDS });
logger.success('commands', 'commands registered for Desire');
