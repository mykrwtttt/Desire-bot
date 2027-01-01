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
if (cmdErrors.length) { logger.error('commands', 'command validation', cmdErrors.join('; '));
  logger.startupStep('commands', false); }
import { makeContext } from './core/helpers.js';
import { enabledModules } from './modules/index.js';
import { startPresenceRotation, applyAppDescription } from './lib/presence.js';
import { accessFor, denialText, cooldownText } from './lib/access.js';
import { ButtonGuard } from './lib/buttonGuard.js';
import { logger } from './lib/logger.js';
import { startOwnerApi } from './lib/ownerApi.js';
import { cardPayload } from './lib/cardReply.js';
import { healthProblems, emptyContentSignal } from './lib/health.js';
import { getBootCache, hashValue, commandsCacheHit } from './lib/bootCache.js';
import { isDesireBotCmdline } from './lib/instanceLock.js';
const buttonGuard = new ButtonGuard();

const client = new Client({ intents: [
  GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers,
  GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent,
  GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildPresences
]});
client.setMaxListeners(30); // many modules listen on ready
const ctx = makeContext(client, config, store, {});
const modules = enabledModules(config.disabledFeatures);
const byCommand = new Map();
for (const m of modules) {
  m.register?.(ctx);
  for (const name of m.commands ?? []) byCommand.set(name, m);
}
logger.info('features', modules.map(m => m.name).join(', '));

async function registerCommands(guild, force = false) {
  // Saved-state fast path: the exact command definitions are hashed
  // every boot and compared with the last successful registration.
  // Unchanged (and registered within the cache TTL) = no Discord
  // re-register call. Any change, doubt or expiry = register as
  // before. A fresh guild join always registers (commands may not
  // exist there yet, whatever the cache says).
  const hash = hashValue(COMMANDS);
  const cache = getBootCache(store.getDb());
  if (!force && commandsCacheHit(cache, hash, guild.id)) {
    logger.success('commands', 'Commands unchanged, saved setup used.');
    logger.savedDataUsed();
    logger.startupStep('commands', true);
    return;
  }
  try {
    const rest = new REST().setToken(config.token);
    const appId = config.clientId || client.user.id; // no hardcoded app/guild IDs
    await rest.put(Routes.applicationGuildCommands(appId, guild.id), { body: COMMANDS });
    cache.commands = { hash, guildId: guild.id, at: Date.now() };
    store.save();
    logger.success('commands', `slash commands registered in ${guild.name}`);
    logger.startupStep('commands', true);
  } catch (e) { logger.error('commands', 'command register failed', e.message);
    logger.startupStep('commands', false);
    setTimeout(() => registerCommands(guild, force).catch(()=>{}), 30_000); }
}
client.once(Events.ClientReady, async (c) => {
  logger.success('bot', `Desire bot online as ${c.user.tag}`);
  logger.startupStep('online', true);
  startPresenceRotation(c); // streaming badge, status rotates every 3h
  applyAppDescription(c); // bot bio
  const guilds = [c.guilds.cache.get(config.guildId)].filter(Boolean);
  if (!guilds.length) logger.startupStep('commands', false);
  for (const g of guilds) await registerCommands(g);
  // One health report per boot: missing channels/roles or a low
  // bot role must never fail silently.
  const problems = healthProblems(guilds[0] || null, config, ctx);
  logger.startupStep('health', !problems.length);
  if (problems.length) {
    logger.error('health', problems.join(' | '));
    if (guilds[0]) await ctx.log(guilds[0], 'bot health check',
      problems.map(x => `» ${x}`).join('\n\n'), 'bot').catch(() => {});
  } else logger.success('health', 'channels, roles and permissions ok');
  startOwnerApi(client, config, ctx); // Brew-only owner DM/send route (BREW_API_KEY)
});
client.on(Events.GuildCreate, (g) => { if (g.id === config.guildId) registerCommands(g, true); });

const emptyContentState = { times: [], warned: false };
client.on(Events.MessageCreate, async (msg) => {
  if (msg.author.bot || msg.webhookId || msg.system || !msg.guild) return;
  // MessageContent intent off in the portal shows up as member
  // messages with no content at all (audit 125): warn staff
  // once instead of features silently doing nothing.
  if (emptyContentSignal(emptyContentState, msg)) {
    logger.error('health', 'member messages arriving with empty content — MessageContent intent is likely off in the developer portal');
    await ctx.log(msg.guild, 'bot health check',
      '» Member messages are arriving with empty content, so proof captions, help answers and automod text checks cannot work.\n\n» Enable the **Message Content Intent** in the Discord developer portal (your app → Bot → Privileged Gateway Intents), then restart the bot.', 'bot')
      .catch(() => {});
  }
  for (const m of modules) {
    if (!m.onMessage || !ctx.isEnabled(m.name)) continue;
    try { if (await m.onMessage(msg, ctx) === false) break; }
    catch (e) { logger.error(m.name, 'A message could not be handled.', e.message); }
  }
});
client.on(Events.ThreadCreate, async (thread) => {
  for (const m of modules) {
    if (!ctx.isEnabled(m.name)) continue;
    try { await m.onThreadCreate?.(thread, ctx); }
    catch (e) { logger.error(m.name, 'A new post could not be handled.', e.message); }
  }
});
client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
  for (const m of modules) {
    if (!ctx.isEnabled(m.name)) continue;
    try { await m.onVoiceState?.(oldState, newState, ctx); }
    catch (e) { logger.error(m.name, 'A voice change could not be handled.', e.message); }
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  const deny = (title, desc) => interaction.reply(
    cardPayload(ctx, { flags: 64, title, desc }));
  try {
    // Desire guild only: no DM commands, no other-server commands/buttons.
    if (!interaction.guild || interaction.guild.id !== config.guildId) {
      if (interaction.isAutocomplete()) return interaction.respond([]).catch(() => {});
      if (interaction.isRepliable()) return deny('commands', 'Commands only work in the Desire server.');
      return;
    }
    if (interaction.isButton() || interaction.isStringSelectMenu()) {
      // Spam guard: duplicate deliveries ignored, one action per
      // message/channel in flight, short cooldown after. Rapid extra
      // presses are silently dropped (no reply spam); help nav/select
      // queued while busy settles on the latest press only.
      const runButton = async (ix) => {
        for (const m of modules) if (ctx.isEnabled(m.name) && await m.onButton?.(ix, ctx)) return;
      };
      const gate = buttonGuard.acquire({
        interactionId: interaction.id, customId: interaction.customId,
        userId: interaction.user.id, messageId: interaction.message?.id || '',
        channelId: interaction.channel?.id || '', payload: interaction,
      });
      if (!gate.ok) return; // duplicate / busy / cooldown / queued-latest
      try { await runButton(interaction); }
      finally {
        const next = gate.release();
        if (next) {
          const g2 = await buttonGuard.acquireQueued({
            interactionId: next.id, customId: next.customId,
            userId: next.user.id, messageId: next.message?.id || '',
            channelId: next.channel?.id || '',
          });
          if (g2.ok) { try { await runButton(next); } finally { g2.release(); } }
        }
      }
      return;
    }
    if (interaction.isModalSubmit()) {
      for (const m of modules)
        if (ctx.isEnabled(m.name) && await m.onModal?.(interaction, ctx)) return;
      return;
    }
    if (interaction.isAutocomplete()) {
      const mod = byCommand.get(interaction.commandName);
      // Typing fires autocomplete repeatedly; 2s per user stops search spam.
      if (ctx.cooldowns.check(`autocomplete:${interaction.commandName}:${interaction.user.id}`, 2))
        return interaction.respond([]).catch(() => {});
      if (mod?.onAutocomplete && ctx.isEnabled(mod.name))
        await mod.onAutocomplete(interaction, ctx).catch(() => {});
      else await interaction.respond([]).catch(() => {});
      return;
    }
    if (!interaction.isChatInputCommand()) return;
    const command = interaction.commandName;
    if (!accessFor(command) || !byCommand.has(command))
      return deny('commands', 'Unknown command.');
    // Handler-side permission gate: default_member_permissions only hides
    // the command, it is never trusted on its own.
    if (!ctx.canUse(command, interaction.member))
      return deny('staff only', denialText(command));
    // Commands only in #cmds (tickets exempt, owner exempt).
    const cmdsId = ctx.channelId(interaction.guild, 'cmds');
    // Help/leaderboard/streak/report and the staff tools run anywhere.
    const anywhere = ['help', 'leaderboard', 'streak', 'report',
      'warn', 'ban', 'timeout'];
    // Quest, profile, xp and quest-change run in #cmds only.
    if (cmdsId && interaction.channel.id !== cmdsId &&
        !anywhere.includes(command) && !ctx.isOwner(interaction.member) &&
        !interaction.channel.name?.startsWith('ticket-'))
      return deny('commands', `Commands only work in ${ctx.chanMention(interaction.guild, 'cmds')}.`);
    const mod = byCommand.get(command);
    if (!ctx.isEnabled(mod.name))
      return deny('commands', 'This feature is currently off.');
    // Cooldown last, after permission/channel checks, so a denied attempt
    // never burns the cooldown and a member can never mention-spam.
    const wait = ctx.checkCooldown(command, {
      userId: interaction.user.id,
      targetId: interaction.options?.getUser?.('user')?.id || null,
      channelId: interaction.channel.id,
      subcommand: interaction.options?.getSubcommand?.(false) || null,
    });
    if (wait) return deny('slow down', cooldownText(command, wait));
    // First command welcome (audit 82): nothing essential is
    // DM-only, and a new member whose DMs are closed still gets
    // the welcome + next step, once, right here.
    const db = ctx.getDb();
    const existing = db.users?.[interaction.user.id];
    const joined = interaction.member?.joinedTimestamp || 0;
    const firstCommand = !existing?.firstCommandSeen &&
      !existing?.xp && !(existing?.game?.goals?.length) &&
      joined && Date.now() - joined < 7 * 86_400_000;
    if (firstCommand) {
      const rec = ctx.user(interaction.user.id);
      rec.firstCommandSeen = true; ctx.save();
    }
    await mod.onCommand(interaction, ctx);
    if (firstCommand && (interaction.replied || interaction.deferred))
      await interaction.followUp(cardPayload(ctx, { flags: 64,
        title: 'welcome to Desire',
        desc: `${ctx.SEP}\n\n» Welcome. Desire is a daily quest game: finish one quest list a day with proof photos, earn XP, and climb from Rank E to SS. Your goals come from the choices you made in onboarding.\n\n» Next step: run \`/quest\` in ${ctx.chanMention(interaction.guild, 'cmds')} to see today's quest.\n\n${ctx.SEP}` }))
        .catch(() => {});
  } catch (e) {
    if (e?.code === 10062) { // unknown interaction: reply window already gone
      logger.info('interaction', 'That button or command had already expired, so it was skipped.'); return;
    }
    logger.error('interaction', 'A command or button failed.', e);
    if (interaction.guild) ctx.log(interaction.guild, 'command error',
      `» **Command:** /${interaction.commandName || 'button'}\n\n» **By:** ${interaction.user?.tag}\n\n» **Error:** ${e.message}`, 'bot').catch(() => {});
    if (interaction.isRepliable() && !interaction.replied && !interaction.deferred)
      await interaction.reply(cardPayload(ctx, { flags: 64, title: 'error',
        desc: 'Something went wrong, please try again.' })).catch(() => {});
    else if (interaction.deferred)
      await interaction.editReply(cardPayload(ctx, { edit: true, title: 'error',
        desc: 'Something went wrong, please try again.' })).catch(() => {});
  }
});

process.on('unhandledRejection', (e) => logger.error('bot', 'An unexpected error happened.', e?.message || e));
for (const sig of ['SIGTERM', 'SIGINT'])
  process.on(sig, async () => { await store.flushStore().catch(() => {}); process.exit(0); });
// Single-instance lock: two copies running at once would double
// every card, reward and penalty. A stale lock (dead pid) is
// taken over; a live one stops this copy.
try {
  const { readFileSync, writeFileSync, mkdirSync } = await import('node:fs');
  mkdirSync('data', { recursive: true });
  let lockPid = 0;
  try { lockPid = Number(readFileSync('data/bot.lock', 'utf8').trim()); } catch {}
  let alive = false;
  if (lockPid && lockPid !== process.pid) {
    // The lock file outlives the container and its pid gets
    // reused by unrelated processes — only a pid whose
    // command line really is this bot counts as alive.
    try {
      const cmdline = readFileSync(`/proc/${lockPid}/cmdline`, 'utf8')
        .replaceAll('\0', ' ');
      alive = isDesireBotCmdline(cmdline);
    } catch { alive = false; }
  }
  if (alive) {
    logger.error('bot', `another Desire bot instance is already running (pid ${lockPid}) — this copy will not start`);
    logger.startupFailed();
    process.exit(1);
  }
  writeFileSync('data/bot.lock', String(process.pid));
} catch (e) { logger.error('bot', 'instance lock check failed', e.message); }
client.login(config.token).catch((e) => {
  logger.error('bot', 'login failed', e.message);
  logger.startupFailed();
  process.exit(1);
});
