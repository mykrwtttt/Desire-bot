// Desire bot bootstrap. All features live in src/modules/ (see
// modules/index.js + _template.js.example for adding upcoming features).
// This file only: creates the client, builds ctx, routes events/commands.
import { Client, GatewayIntentBits, REST, Routes, Events } from 'discord.js';
import { config, requireToken } from './config.js';
requireToken(); // bot startup only — tests import config without a token
import * as store from './store.js';
import { COMMANDS } from './lib/commands.js';
import { validateCommands } from './lib/anticheat.js';
const cmdErrors = validateCommands(COMMANDS);
if (cmdErrors.length) console.error('command validation:', cmdErrors.join('; '));
import { makeContext } from './core/helpers.js';
import { enabledModules } from './modules/index.js';
import { loadSettings, persistSettings } from './settings.js';
import { applyPresence, applyAppDescription } from './lib/presence.js';

const client = new Client({ intents: [
  GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers,
  GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent,
  GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildPresences, // music: who is in voice
]});
loadSettings(config); // saved internal settings (data/config.json)
const ctx = makeContext(client, config, store, { saveSettings: () => persistSettings(config) });
const modules = enabledModules(config.disabledFeatures);
const byCommand = new Map();
for (const m of modules) {
  m.register?.(ctx);
  for (const name of m.commands ?? []) byCommand.set(name, m);
}
console.log('features:', modules.map(m => m.name).join(', '));

async function registerCommands(guild) {
  try {
    const rest = new REST().setToken(config.token);
    const appId = config.clientId || client.user.id; // no hardcoded app/guild IDs
    await rest.put(Routes.applicationGuildCommands(appId, guild.id), { body: COMMANDS });
    console.log(`slash commands registered in ${guild.name}`);
  } catch (e) { console.error('command register failed:', e.message);
    setTimeout(() => registerCommands(guild).catch(()=>{}), 30_000); }
}
client.once(Events.ClientReady, async (c) => {
  console.log(`Desire bot online as ${c.user.tag}`);
  applyPresence(c); // streaming badge + custom status
  applyAppDescription(c); // bot bio
  const guilds = [c.guilds.cache.get(config.guildId)].filter(Boolean);
  for (const g of guilds) await registerCommands(g);
});
client.on(Events.GuildCreate, (g) => { if (g.id === config.guildId) registerCommands(g); });

client.on(Events.MessageCreate, async (msg) => {
  if (msg.author.bot || msg.webhookId || msg.system || !msg.guild) return;
  for (const m of modules) {
    if (!m.onMessage || !ctx.isEnabled(m.name)) continue;
    try { if (await m.onMessage(msg, ctx) === false) break; }
    catch (e) { console.error(`${m.name} onMessage:`, e.message); }
  }
});
client.on(Events.ThreadCreate, async (thread) => {
  for (const m of modules) {
    if (!ctx.isEnabled(m.name)) continue;
    try { await m.onThreadCreate?.(thread, ctx); }
    catch (e) { console.error(`${m.name} onThreadCreate:`, e.message); }
  }
});
client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
  for (const m of modules) {
    if (!ctx.isEnabled(m.name)) continue;
    try { await m.onVoiceState?.(oldState, newState, ctx); }
    catch (e) { console.error(`${m.name} onVoiceState:`, e.message); }
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (interaction.isButton()) {
      for (const m of modules) if (ctx.isEnabled(m.name) && await m.onButton?.(interaction, ctx)) return;
      return;
    }
    if (interaction.isAutocomplete()) {
      const mod = byCommand.get(interaction.commandName);
      if (mod?.onAutocomplete && ctx.isEnabled(mod.name))
        await mod.onAutocomplete(interaction, ctx).catch(() => {});
      else await interaction.respond([]).catch(() => {});
      return;
    }
    if (!interaction.isChatInputCommand() && !interaction.isMessageContextMenuCommand()) return;
    // Commands only in #cmds (tickets exempt, owner exempt).
    const cmdsId = ctx.channelId(interaction.guild, 'cmds');
    // Moderation/utility act on the current channel, so they run anywhere.
    const anywhere = ['help', 'stats', 'ping', 'rank', 'leaderboard', 'streak', 'report', 'profile',
      'translate', 'Translate to English', // on-demand, ephemeral: useful in #chat itself
      'purge', 'ban', 'kick', 'timeout', 'untimeout', 'warn', 'slowmode', 'lock', 'unlock',
      'warnings', 'announce', // staff tools, ephemeral replies
      'partner-test', 'support-test']; // staff force runs inside the forum post itself
    if (cmdsId && interaction.channel.id !== cmdsId &&
        !anywhere.includes(interaction.commandName) &&
        !interaction.channel.name?.startsWith('ticket-'))
      return interaction.reply({ ephemeral: true, embeds: [ctx.embed('commands', 'Commands only work in #cmds.')] });
    const mod = byCommand.get(interaction.commandName);
    if (!mod || !ctx.isEnabled(mod.name))
      return interaction.reply({ ephemeral: true, embeds: [ctx.embed('Desire', 'This feature is currently off.')] });
    await mod.onCommand(interaction, ctx);
  } catch (e) {
    console.error('interaction error:', e);
    if (interaction.guild) ctx.log(interaction.guild, 'command error',
      `» /${interaction.commandName || 'button'} by ${interaction.user?.tag}\n» ${e.message}`, 'bot').catch(() => {});
    if (interaction.isRepliable() && !interaction.replied && !interaction.deferred)
      await interaction.reply({ ephemeral: true, embeds: [ctx.embed('Desire', 'Something went wrong, please try again.')] }).catch(() => {});
    else if (interaction.deferred)
      await interaction.editReply({ embeds: [ctx.embed('Desire', 'Something went wrong, please try again.')] }).catch(() => {});
  }
});

process.on('unhandledRejection', (e) => console.error('unhandled:', e?.message || e));
for (const sig of ['SIGTERM', 'SIGINT'])
  process.on(sig, async () => { await store.flushStore().catch(() => {}); process.exit(0); });
client.login(config.token);
