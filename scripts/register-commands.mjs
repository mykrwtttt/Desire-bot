// Manual slash-command registration (bot also does this on startup, for
// every guild it is in — normally you never need this script).
// Usage: DISCORD_TOKEN=... CLIENT_ID=... GUILD_ID=... node scripts/register-commands.mjs
import { REST, Routes } from 'discord.js';
import { COMMANDS } from '../src/lib/commands.js';
const { DISCORD_TOKEN: token, CLIENT_ID: clientId, GUILD_ID: guildId } = process.env;
if (!token || !clientId || !guildId) {
  console.error('DISCORD_TOKEN, CLIENT_ID and GUILD_ID env chahiye (kuch hardcode ni hai)');
  process.exit(1);
}
const rest = new REST().setToken(token);
await rest.put(Routes.applicationGuildCommands(clientId, guildId), { body: COMMANDS });
console.log('commands registered');
