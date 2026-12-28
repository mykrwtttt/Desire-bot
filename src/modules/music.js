import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { PermissionFlagsBits } from 'discord.js';
import {
  joinVoiceChannel, createAudioPlayer, createAudioResource, StreamType,
  AudioPlayerStatus, VoiceConnectionStatus, NoSubscriberBehavior, entersState,
  getVoiceConnection,
} from '@discordjs/voice';
import { GuildQueue, formatDuration } from '../lib/queue.js';
import { parseQuery, ytdlpTarget, tracksFromInfo, searchVariants, autocompleteChoices } from '../lib/musicQuery.js';
import { YT_CLIENTS, YT_FORMATS, SELF_TEST_URL, attemptPlan, nextAttemptIndex, ytArgs as buildYtArgs, isBotCheck, isImpersonateError, musicFailText, verboseTailChunks, potObtainedFrom, redactVerbose } from '../lib/ytdlp.js';
import { startPotProvider, potReadyPromise, potUrl, potEnv, pluginDir, canImpersonate, jsRuntime } from '../lib/potProvider.js';
import { ytdlpCommand, pipEnv } from '../lib/ytdlpBin.js';
import { progressBar } from '../lib/ui.js';

// Real music, kept light for HostMyBot free (256MB RAM / 50% CPU):
//   extractor = yt-dlp binary (youtube-dl-exec downloads it on npm install;
//               YTDLP_PATH env or a system yt-dlp also work)
//   voice     = @discordjs/voice + opusscript (wasm, no native build)
//   transcode = ffmpeg-static, found automatically by prism-media
// No discord-player / play-dl: heavier, and play-dl's YouTube stream is
// currently broken. One queue per guild; bot joins the user's voice channel,
// or the lounge channel when the user is not in voice.
// The focus channel stays silent (no music).

// Song-name search + autocomplete use SoundCloud's full public catalog
// (scsearch) because YouTube bot-checks datacenter IPs; yt: prefix and
// YouTube links still try YouTube (PO-token ladder below) and fall back
// to a SoundCloud match when the stream is blocked. No cookies. Bot-check on
// datacenter IPs (GitHub Actions) is fought with: bundled bgutil PO-token
// provider on localhost + plugin, client ladder web -> mweb -> android_vr
// -> tv_downgraded -> web_embedded rotated on bot-check/403, node JS
// runtime, chrome impersonation on the standalone binary. If every client
// fails the user gets a clean error embed. A hard-flagged IP may still
// block YouTube; nothing here can promise otherwise.
let impersonateOff = false;
function ytArgs(client, extra = {}) {
  return buildYtArgs(client, {
    potUrl: potUrl(), pluginDir: pluginDir(), jsRuntime: jsRuntime(),
    impersonate: canImpersonate() && !impersonateOff, ...extra,
  });
}
// Verified resolver: standalone (smoke-checked) > pip module >
// bundled zipapp. A corrupt standalone is quarantined, never retried.
const ytdlpSpawn = (config, args) => {
  const c = ytdlpCommand(config);
  return spawn(c.cmd, [...c.prefix, ...args],
    { env: c.kind === 'pip' ? pipEnv(potEnv()) : potEnv() });
};
// Resolve a query/URL to tracks via yt-dlp JSON (search or playlist, capped).
async function resolveTracks(config, parsed, requestedBy) {
  if (parsed.source === 'soundcloud') return resolveSoundCloud(config, parsed, requestedBy);
  let lastErr;
  for (const client of YT_CLIENTS) {
    try { return await resolveOnce(config, parsed, requestedBy, client); }
    catch (e) {
      lastErr = e;
      if (isImpersonateError(e.message) && !impersonateOff) {
        impersonateOff = true; // zipapp/no curl_cffi: retry ladder without it
        return resolveTracks(config, parsed, requestedBy);
      }
      // Retry every client on ANY failure (bot-check, 403, format,
      // network) — a different client often succeeds.
      console.error(`music resolve ${client} failed:`, e.message);
    }
  }
  throw lastErr;
}
function resolveOnce(config, parsed, requestedBy, client) {
  return new Promise((resolve, reject) => {
    const args = ['--dump-single-json', '--flat-playlist', '--playlist-end', '50', '--retries', '3',
      '--no-warnings', '--quiet', ...(client ? ytArgs(client) : []), ytdlpTarget(parsed)];
    const proc = ytdlpSpawn(config, args);
    let out = '', err = '';
    const timer = setTimeout(() => { proc.kill('SIGKILL'); reject(new Error('search timeout')); }, client ? 45_000 : 20_000); // tv_samsung JS solving is slow
    proc.stdout.on('data', d => { out += d; });
    proc.stderr.on('data', d => { err += d; });
    proc.on('error', e => { clearTimeout(timer); reject(e); });
    proc.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(err.trim().split('\n').pop() || `yt-dlp exit ${code}`));
      try { resolve(tracksFromInfo(JSON.parse(out), requestedBy)); }
      catch { reject(new Error('yt-dlp bad output')); }
    });
  });
}

// SoundCloud resolve: no PO-token/client args needed. Search tries the
// exact query, then a cleaned variant, merging hits so the catalog
// feels broad (not a tiny list) even for messy song names.
async function resolveSoundCloud(config, parsed, requestedBy) {
  if (parsed.kind === 'url') return resolveOnce(config, parsed, requestedBy, null);
  const seen = new Set(); const out = [];
  for (const q of searchVariants(parsed.target)) {
    const tracks = await resolveOnce(config,
      { kind: 'search', source: 'soundcloud', target: q }, requestedBy, null)
      .catch(() => []);
    for (const t of tracks) if (!seen.has(t.url)) { seen.add(t.url); out.push(t); }
    if (out.length >= 10) break;
  }
  if (!out.length) throw new Error('nothing found on SoundCloud');
  return out;
}
// Autocomplete search with a short cache; Discord gives ~3s, so keep
// it to one scsearch15 call (flat, no per-track extraction).
const acCache = new Map();
async function autocompleteSearch(config, query) {
  const key = query.toLowerCase();
  const hit = acCache.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.choices;
  const tracks = await resolveOnce(config,
    { kind: 'search', source: 'soundcloud', target: query }, null, null);
  const choices = autocompleteChoices(tracks);
  acCache.set(key, { at: Date.now(), choices });
  if (acCache.size > 100) acCache.delete(acCache.keys().next().value);
  return choices;
}

// Professional now-playing card.
function trackEmbed(ctx, s, title = 'Now playing') {
  const t = s.queue.current; if (!t) return ctx.embed(title, 'The queue is empty.');
  const elapsed = s.startedAt ? Math.floor((Date.now() - s.startedAt) / 1000) : 0;
  const bar = t.duration ? `${progressBar(Math.min(elapsed, t.duration), t.duration, 14)}` : '';
  return ctx.embed(title,
    `**[${t.title}](${t.url})**\n\n${bar ? `${bar}\n\n` : ''}${ctx.SEP}`,
    { thumbnail: t.thumbnail || undefined, fields: [
      { name: '⏱️ Duration', value: formatDuration(t.duration), inline: true },
      { name: '🔊 Volume', value: `${Math.round(s.volume * 100)}%`, inline: true },
      { name: '📋 Queue', value: s.queue.tracks.length ? `${s.queue.tracks.length} song(s) next` : 'empty', inline: true },
      { name: 'Requested by', value: t.requestedBy ? `<@${t.requestedBy}>` : 'Desire', inline: true },
      { name: '🔁 Loop', value: s.queue.loop, inline: true },
      { name: '🎙️ Source', value: t.source || 'youtube', inline: true },
    ] });
}
const sessions = new Map(); // guildId -> session
function getSession(guildId, ctx) {
  let s = sessions.get(guildId);
  if (!s) {
    s = {
      queue: new GuildQueue(ctx.config.musicMaxQueue),
      player: createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Pause } }),
      connection: null, textChannel: null, proc: null, volume: 1, resource: null,
      idleTimer: null, emptyTimer: null, stopping: false,
    };
    s.player.on(AudioPlayerStatus.Idle, () => advance(guildId, ctx));
    s.player.on('error', e => {
      console.error('music player error:', e.message);
      advance(guildId, ctx);
    });
    sessions.set(guildId, s);
  }
  return s;
}
function killProc(s) { if (s.proc) { try { s.proc.kill('SIGKILL'); } catch {} s.proc = null; } }
function destroySession(guildId) {
  const s = sessions.get(guildId); if (!s) return;
  clearTimeout(s.idleTimer); clearTimeout(s.emptyTimer);
  killProc(s); s.queue.clear();
  try { s.player.stop(true); } catch {}
  try { s.connection?.destroy(); } catch {}
  sessions.delete(guildId);
}
// Play s.queue.current, or leave after an idle grace period when queue ends.
function playCurrent(guildId, ctx) {
  const s = sessions.get(guildId); if (!s) return;
  const track = s.queue.current;
  if (!track) {
    clearTimeout(s.idleTimer);
    if (!ctx.config.music247)
      s.idleTimer = setTimeout(() => destroySession(guildId), ctx.config.musicIdleLeaveSec * 1000);
    return;
  }
  clearTimeout(s.idleTimer); killProc(s);
  if (s.attemptTrack !== track) { s.attemptTrack = track; s.attemptIdx = 0; }
  const plan = attemptPlan();
  const attempt = plan[Math.min(s.attemptIdx || 0, plan.length - 1)];
  const isSC = track.source === 'soundcloud';
  const proc = ytdlpSpawn(ctx.config, isSC
    ? ['-f', 'bestaudio/best', '-o', '-', '--no-playlist', '--no-warnings', '--quiet', '--retries', '3', track.url]
    : ['-f', attempt.format, '-o', '-', '--no-playlist', '--no-warnings', '--quiet', '--retries', '3',
       ...ytArgs(attempt.client), track.url]);
  s.proc = proc;
  let err = '';
  s.streamError = null; s.streamBytes = 0;
  proc.stderr.on('data', d => { err = (err + d).slice(-500); });
  proc.stdout.on('data', d => { s.streamBytes += d.length; });
  proc.on('error', e => { s.streamError = e.message; console.error('yt-dlp spawn failed:', e.message); });
  proc.on('close', async code => {
    if (code !== 0 && s.streamBytes === 0) {
      const why = err.trim().split('\n').pop() || `yt-dlp exit ${code}`;
      // Rotate through the whole client ladder on bot-check/403.
      if (isImpersonateError(why) && !impersonateOff) {
        impersonateOff = true;
        return playCurrent(guildId, ctx);
      }
      const nextIdx = nextAttemptIndex(attemptPlan(), s.attemptIdx || 0, why);
      if (nextIdx < attemptPlan().length) {
        s.attemptIdx = nextIdx;
        const next = attemptPlan()[s.attemptIdx];
        console.error(`music stream failed (${why}), trying ${next.client} / ${next.format}`);
        return playCurrent(guildId, ctx);
      }
      // YouTube blocked this host: swap in a SoundCloud match by title
      // instead of failing the song outright.
      if (!isSC && !track.scFallbackTried) {
        track.scFallbackTried = true;
        try {
          const alt = await resolveSoundCloud(ctx.config,
            { kind: 'search', source: 'soundcloud', target: track.title }, track.requestedBy);
          if (alt.length && s.queue.current === track) {
            Object.assign(track, alt[0], { announced: false });
            s.attemptIdx = 0; s.attemptTrack = null;
            ctx.log?.(s.guild, '🎧 music SoundCloud fallback',
              `» YouTube blocked, playing SoundCloud match: ${track.title}`, 'bot').catch?.(() => {});
            return playCurrent(guildId, ctx);
          }
        } catch {}
      }
      s.streamError = why;
      console.error('music stream failed:', why);
      ctx.log?.(s.guild, '🎧 music stream failed', `» ${track.title}\n» ${why}`, 'bot').catch?.(() => {});
      s.textChannel?.send({ embeds: [ctx.embed('could not play',
        `**${track.title}**\n\n${musicFailText(isBotCheck(why))}`)] }).catch(() => {});
    }
  });
  proc.stdout.on('error', () => {});
  const resource = createAudioResource(proc.stdout, {
    inputType: StreamType.Arbitrary, metadata: track, inlineVolume: true,
  });
  resource.volume?.setVolume(s.volume);
  s.resource = resource; s.startedAt = Date.now();
  resource.playStream.on('error', e => console.error('music stream error:', e.message, err));
  s.player.play(resource);
  // Announce once per track, only when audio actually starts.
  entersState(s.player, AudioPlayerStatus.Playing, 60_000).then(() => {
    if (track.announced || s.queue.current !== track) return;
    track.announced = true;
    s.textChannel?.send({ embeds: [trackEmbed(ctx, s)] }).catch(() => {});
  }).catch(() => {});
}
function advance(guildId, ctx) {
  const s = sessions.get(guildId); if (!s || s.stopping) return;
  killProc(s);
  s.queue.next();
  playCurrent(guildId, ctx);
}

async function ensureConnection(interaction, ctx) {
  const guild = interaction.guild;
  const userChannel = interaction.member.voice?.channel;
  const lounge = ctx.channelOf(guild, 'lounge');
  const target = userChannel || (lounge?.isVoiceBased() ? lounge : null);
  if (!target) return { error: 'Join a voice channel first, or join the lounge voice channel.' };
  if (target.id === ctx.channelId(guild, 'focus'))
    return { error: 'Focus stays silent. Music plays in the lounge.' };
  const me = guild.members.me;
  const perms = target.permissionsFor(me);
  if (!perms?.has([PermissionFlagsBits.Connect, PermissionFlagsBits.Speak]))
    return { error: `I need Connect + Speak permission in ${target}.` };
  let existing = getVoiceConnection(guild.id);
  // Stale connection: cached state says Ready but bot is not actually in
  // voice (seen live: 'playing' reply, bot never joined). Trust the
  // guild voice state, not the cached connection.
  if (existing && guild.members.me?.voice?.channelId !== existing.joinConfig.channelId) {
    try { existing.destroy(); } catch {}
    existing = null;
  }
  if (existing && existing.joinConfig.channelId !== target.id) {
    const s = sessions.get(guild.id);
    if (s?.queue.current) return { error: `Music is already playing in <#${existing.joinConfig.channelId}>. Join there.` };
    existing.destroy();
  }
  const connection = existing?.joinConfig.channelId === target.id ? existing : joinVoiceChannel({
    channelId: target.id, guildId: guild.id,
    adapterCreator: guild.voiceAdapterCreator, selfDeaf: true,
  });
  connection.on(VoiceConnectionStatus.Disconnected, async () => {
    try {
      await Promise.race([
        entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
        entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
      ]);
    } catch { destroySession(guild.id); }
  });
  await entersState(connection, VoiceConnectionStatus.Ready, 15_000);
  return { connection, channel: target };
}

// Startup self-test: resolve a known YouTube video through the client
// ladder and report to #bot-logs, so a broken host/IP is visible at boot
// instead of on the first /play.
function verboseProbe(ctx) {
  return new Promise(resolve => {
    // mweb first, player_skip + fetch_pot=always + pot_trace: forces
    // the tokenized innertube request and traces token fetching, so
    // #bot-logs shows obtained YES/NO with the reason.
    const proc = ytdlpSpawn(ctx.config, ['-v', '--skip-download', '--no-playlist', '-f', YT_FORMATS[0], ...ytArgs('mweb', { potTrace: true }), SELF_TEST_URL]);
    let err=''; const t=setTimeout(()=>{proc.kill('SIGKILL');resolve(err);},45_000);
    // Keep the full verbose output (64k cap): the old 8k tail cut the
    // pot_trace lines, so bot-logs showed NO with no reason.
    proc.stderr.on('data',d=>{err=(err+d).slice(-65536);});
    proc.stdout.on('data',d=>{err=(err+d).slice(-65536);});
    proc.on('error',()=>{clearTimeout(t);resolve(err);});
    proc.on('close',()=>{clearTimeout(t);resolve(err);});
  });
}
function streamCheck(ctx, client) {
  return new Promise((resolve, reject) => {
    const proc = ytdlpSpawn(ctx.config,
      ['--get-url', '-f', YT_FORMATS[0], '--no-playlist', '--no-warnings', '--quiet',
       ...ytArgs(client), SELF_TEST_URL]);
    let out = '', err = '';
    const t = setTimeout(() => { proc.kill('SIGKILL'); reject(new Error('stream check timeout')); }, 60_000);
    proc.stdout.on('data', d => { out += d; });
    proc.stderr.on('data', d => { err += d; });
    proc.on('error', e => { clearTimeout(t); reject(e); });
    proc.on('close', code => {
      clearTimeout(t);
      if (code === 0 && /^https?:\/\//m.test(out)) return resolve(true);
      reject(new Error(err.trim().split('\n').pop() || `yt-dlp exit ${code}`));
    });
  });
}
async function selfTest(ctx, log) {
  const verbose = await verboseProbe(ctx);
  const potObtained = potObtainedFrom(verbose);
  log('music PO-token check', `» PO token obtained: ${potObtained ? 'YES' : 'NO'} · provider: ${potUrl() || 'NOT READY'} (http only)\n» full verbose tail in next message(s), tokens redacted`);
  // Full verbose stderr tail (redacted, chunked for embed limits) so
  // the exact pot trace / plugin error is visible in #bot-logs.
  const chunks = verboseTailChunks(verbose);
  if (!chunks.length) log('music verbose tail', '» (empty — yt-dlp produced no output)');
  chunks.forEach((c, i) => log(`music verbose tail ${i + 1}/${chunks.length}`,
    '» ' + c.split('\n').join('\n» ')));
  // Real stream check, not --flat-playlist metadata: extraction must
  // hand back a playable audio URL (that is where bot-check / missing
  // JS runtime / missing PO token actually bite).
  const failures = [];
  for (const client of YT_CLIENTS) {
    try {
      await streamCheck(ctx, client);
      log('music self-test passed',
        `» YouTube stream OK via client ${client} · js runtime ${jsRuntime()} · formats ${YT_FORMATS.join(' → ')}`);
      return true;
    } catch (e) {
      console.error(`music self-test ${client}:`, e.message);
      failures.push(`» ${client}: ${redactVerbose(e.message).slice(0, 160)}`);
    }
  }
  // Per-client reasons in #bot-logs: bot-check on all = flagged IP;
  // format/SABR errors = client/format problem. Very different fixes.
  log('music self-test failed',
    `» YouTube stream failed on every client. Music may not work on this host/IP.\n${failures.join('\n')}`);
  return false;
}
// 24/7 mode: sit in lounge even when empty. One bot = one voice channel
// per server (Discord limit), so music cannot play in several channels
// at once without extra bot accounts; queue stays per guild.
async function joinLounge247(ctx, log) {
  const guild = ctx.client.guilds?.cache.get(ctx.config.guildId) || ctx.client.guilds?.cache.first();
  const lounge = guild && ctx.channelOf(guild, 'lounge');
  if (!guild || !lounge?.isVoiceBased()) return false;
  const s = getSession(guild.id, ctx);
  const fake = { guild, member: { voice: { channel: lounge } } };
  const joined = await ensureConnection(fake, ctx).catch(e => ({ error: e.message }));
  if (joined.error) { log?.('24/7 join failed', `» ${joined.error}`); return false; }
  s.connection = joined.connection; s.guild = guild;
  joined.connection.subscribe(s.player);
  return true;
}
export default {
  name: 'music',
  // Startup: PO-token provider + yt-dlp nightly update check (non-fatal,
  // failures go to #bot-logs once the client is ready).
  register(ctx) {
    const log = (title, desc) => {
      console.error(title, desc);
      const guild = ctx.client.guilds?.cache.get(ctx.config.guildId) || ctx.client.guilds?.cache.first();
      if (guild) ctx.log(guild, title, desc, 'bot').catch(() => {});
    };
    const boot = () => { ytdlpCommand(ctx.config, log); startPotProvider(log);
      if (ctx.config.music247) setTimeout(() => joinLounge247(ctx, log).catch(() => {}), 5_000);
      // Self-test only after the /get_pot token probe settles (ready =
      // token actually minted), capped so a hung provider cannot
      // delay the report forever.
      Promise.race([potReadyPromise(), new Promise(r => setTimeout(r, 75_000))])
        .then(() => selfTest(ctx, log).catch(() => {})); };
    if (ctx.client.isReady?.()) boot();
    else ctx.client.once('ready', boot);
  },
  commands: ['play', 'skip', 'stop', 'queue', 'pause', 'resume', 'volume', '247', 'nowplaying', 'loop', 'shuffle'],
  // /play typing suggestions: SoundCloud catalog search, pick to play
  // exactly that track. Links / yt: queries get no suggestions.
  async onAutocomplete(interaction, ctx) {
    const focused = interaction.options.getFocused(true);
    const q = (focused.value || '').trim();
    if (focused.name !== 'query' || q.length < 2 || /^https?:\/\//i.test(q) || /^yt:/i.test(q))
      return interaction.respond([]);
    const choices = await autocompleteSearch(ctx.config, q.replace(/^sc:\s*/i, ''))
      .catch(() => []);
    return interaction.respond(choices).catch(() => {});
  },
  // Leave when the voice channel empties of humans (60s grace).
  async onVoiceState(oldState, newState, ctx) {
    const guildId = (newState.guild || oldState.guild).id;
    const s = sessions.get(guildId); if (!s?.connection) return;
    const channelId = s.connection.joinConfig.channelId;
    const channel = (newState.guild || oldState.guild).channels.cache.get(channelId);
    const humans = channel ? channel.members.filter(m => !m.user.bot).size : 0;
    clearTimeout(s.emptyTimer);
    if (humans === 0 && !ctx.config.music247) s.emptyTimer = setTimeout(() => destroySession(guildId), 60_000);
  },
  // Prefix: !play <song/link> · !skip · !stop · !queue · !pause · !resume · !volume 80
  async onMessage(msg, ctx) {
    if (!msg.content.startsWith('!')) return true;
    const [raw, ...rest] = msg.content.slice(1).trim().split(/\s+/);
    const cmd = (raw || '').toLowerCase();
    if (!['play', 'skip', 'stop', 'queue', 'pause', 'resume', 'volume'].includes(cmd)) return true;
    const query = rest.join(' ');
    let deferred = null;
    const shim = {
      commandName: cmd, guild: msg.guild, member: msg.member,
      channel: msg.channel, user: msg.author,
      options: {
        getSubcommand: () => cmd,
        getString: (n) => n === 'query' ? query : null,
        getInteger: (n) => n === 'percent' ? Math.max(0, Math.min(150, parseInt(rest[0]) || 100)) : null,
      },
      reply: (p) => msg.channel.send(typeof p === 'string' ? { content: p } : p),
      deferReply: async () => { deferred = await msg.channel.send({ embeds: [ctx.embed('music', 'Searching…')] }).catch(() => null); },
      editReply: async (p) => {
        const payload = typeof p === 'string' ? { content: p } : p;
        if (deferred) return deferred.edit(payload).catch(() => msg.channel.send(payload));
        return msg.channel.send(payload);
      },
    };
    try { await this.onCommand(shim, ctx); }
    catch (e) { console.error('music prefix:', e.message); }
    return false;
  },
  async onCommand(interaction, ctx) {
    const sub = interaction.commandName;
    const guildId = interaction.guild.id;
    const s = getSession(guildId, ctx);
    const reply = (content) => interaction.reply({ ephemeral: true,
      embeds: [ctx.embed('music', content)] });

    if (sub === '247') {
      if (!ctx.isStaff(interaction.member)) return reply('Only mods can toggle 24/7 mode.');
      ctx.config.music247 = !ctx.config.music247;
      ctx.saveSettings?.();
      clearTimeout(s.idleTimer); clearTimeout(s.emptyTimer);
      if (ctx.config.music247) {
        const ok = s.connection ? true : await joinLounge247(ctx, null);
        return interaction.reply({ embeds: [ctx.embed('24/7 mode on',
          ok ? 'I will stay in the lounge voice channel, even when it is empty.\n\nUse `/247` again to turn it off.'
             : '24/7 is on, but I could not join the lounge. Check my Connect permission there.')] });
      }
      if (!s.queue.current) destroySession(guildId);
      return interaction.reply({ embeds: [ctx.embed('24/7 mode off',
        'I will leave voice when the queue ends or the channel is empty.')] });
    }
    if (sub === 'play') {
      const parsed = parseQuery(interaction.options.getString('query', true));
      if (parsed.kind === 'empty') return reply('Give me a song name, a SoundCloud link, or a YouTube link.');
      if (parsed.kind === 'unsupported')
        return reply('That link is not supported. Share a song name, a SoundCloud link, or a YouTube link.');
      await interaction.deferReply();
      let tracks;
      try { tracks = await resolveTracks(ctx.config, parsed, interaction.user.id); }
      catch (e) {
        console.error('music resolve failed:', e.message);
        ctx.log?.(interaction.guild, '🎧 music search failed',
          `» ${parsed.target}\n» ${e.message}`, 'bot').catch?.(() => {});
        return interaction.editReply({ embeds: [ctx.embed('could not play',
          musicFailText(isBotCheck(e.message)))] });
      }
      // Search: play the first hit. URL/playlist: queue everything found.
      if (parsed.kind === 'search') tracks = tracks.slice(0, 1);
      if (!tracks.length) return interaction.editReply({ embeds: [ctx.embed('music', 'Nothing found. Try a different name, or pick from the suggestions while typing.')] });
      const joined = await ensureConnection(interaction, ctx).catch(e => ({ error: e.message }));
      if (joined.error) return interaction.editReply({ embeds: [ctx.embed('music', joined.error)] });
      s.connection = joined.connection; s.textChannel = interaction.channel; s.guild = interaction.guild;
      joined.connection.subscribe(s.player);
      const wasPlaying = !!s.queue.current;
      const mine = s.queue.tracks.filter(t=>t.requestedBy===interaction.user.id).length + (s.queue.current?.requestedBy===interaction.user.id?1:0);
      if (!ctx.isStaff(interaction.member)) tracks = tracks.slice(0, Math.max(0, 5-mine));
      if (!tracks.length) return interaction.editReply({ embeds: [ctx.embed('music', 'You already have 5 songs in the queue. Let some finish first.')] });
      const accepted = s.queue.add(tracks);
      if (!accepted) return interaction.editReply({ embeds: [ctx.embed('music', 'The queue is full. Let some songs finish first.')] });
      if (!wasPlaying) {
        s.queue.next(); playCurrent(guildId, ctx);
        // Only claim 'playing' once audio actually starts / bytes flow.
        const started = await Promise.race([
          entersState(s.player, AudioPlayerStatus.Playing, 45_000).then(() => true).catch(() => false),
          new Promise(r => setTimeout(() => r(s.streamBytes > 0), 45_000)),
        ]);
        if (!started || s.streamError) {
          const why = s.streamError || 'audio did not start (stream timeout)';
          ctx.log?.(interaction.guild, '🎧 music failed', `» ${tracks[0].title}\n» ${why}`, 'bot').catch?.(() => {});
          return interaction.editReply({ embeds: [ctx.embed('could not play',
            musicFailText(isBotCheck(why)))] });
        }
      }
      if (!wasPlaying) { if (s.queue.current) s.queue.current.announced = true; return interaction.editReply({ embeds: [trackEmbed(ctx, s)] }); }
      const first = tracks[0];
      const pos = s.queue.tracks.length - accepted + 1;
      return interaction.editReply({ embeds: [ctx.embed('queued',
        `**[${first.title}](${first.url})**\n\n${ctx.SEP}`,
        { thumbnail: first.thumbnail || undefined, fields: [
          { name: '⏱️ Duration', value: formatDuration(first.duration), inline: true },
          { name: '📋 Position', value: `#${pos} in queue`, inline: true },
          { name: '🎙️ Voice', value: `${joined.channel}`, inline: true },
          ...(accepted > 1 ? [{ name: '➕ Playlist', value: `+${accepted - 1} more songs`, inline: true }] : []),
        ] })] });
    }
    if (sub === 'join') {
      const joined = await ensureConnection(interaction, ctx).catch(e => ({ error: e.message }));
      if (joined.error) return reply(joined.error);
      s.connection = joined.connection; s.textChannel = interaction.channel;
      joined.connection.subscribe(s.player);
      return reply(`Joined ${joined.channel}\n\nUse \`/play <song>\`.`);
    }
    const control = ['pause','resume','skip','stop','volume','loop','shuffle','remove','leave'];
    if (control.includes(sub) && s.queue.current && !ctx.isStaff(interaction.member)
        && s.queue.current.requestedBy !== interaction.user.id) {
      const vc = interaction.guild.members.me?.voice?.channel;
      const humans = vc ? vc.members.filter(m=>!m.user.bot).size : 0;
      if (humans > 1) return reply('Only the person who requested this song (or staff) can control it while others are listening.');
    }
    if (sub === 'pause') {
      if (!s.queue.current) return reply('Nothing is playing right now.');
      s.player.pause(); return reply('⏸️ Paused. Use `/resume` to continue.');
    }
    if (sub === 'resume') {
      if (!s.queue.current) return reply('Nothing is playing right now.');
      s.player.unpause(); return reply('▶️ Resumed.');
    }
    if (sub === 'skip') {
      if (!s.queue.current) return reply('Nothing is playing right now.');
      const skipped = s.queue.current.title;
      killProc(s); s.queue.skip(); playCurrent(guildId, ctx);
      return reply(`⏭️ Skipped: **${skipped}**`);
    }
    if (sub === 'stop' || sub === 'leave') {
      if (sub === 'stop' && ctx.config.music247) {
        killProc(s); s.queue.clear(); try { s.player.stop(true); } catch {}
        return reply('⏹️ Music stopped, queue cleared. 24/7 is on, so I am staying in voice.');
      }
      if (sub === 'leave' && ctx.config.music247) { ctx.config.music247 = false; ctx.saveSettings?.(); }
      destroySession(guildId);
      return reply(sub === 'stop' ? '⏹️ Music stopped, queue cleared.' : '👋 Left the voice channel.');
    }
    if (sub === 'volume') {
      const percent = interaction.options.getInteger('percent', true);
      s.volume = percent / 100;
      s.resource?.volume?.setVolume(s.volume);
      return reply(`🔊 Volume: **${percent}%**`);
    }
    if (sub === 'loop') {
      const mode = interaction.options.getString('mode', true);
      s.queue.loop = mode; return reply(`🔁 Loop: **${mode}**`);
    }
    if (sub === 'shuffle') { s.queue.shuffle(); return reply('Queue shuffled.'); }
    if (sub === 'remove') {
      const removed = s.queue.remove(interaction.options.getInteger('position', true));
      return reply(removed ? `🗑️ Removed: **${removed.title}**` : 'Nothing at that position.');
    }
    // queue / nowplaying
    const cur = s.queue.current;
    if (!cur) return reply('The queue is empty. Use `/play <song>`');
    const lines = s.queue.tracks.slice(0, 10)
      .map((t, i) => `${i + 1}. ${t.title} · ${formatDuration(t.duration)}`);
    if (sub === 'nowplaying')
      return interaction.reply({ embeds: [trackEmbed(ctx, s)] });
    return interaction.reply({ embeds: [ctx.embed('queue',
      `**Now:** [${cur.title}](${cur.url}) · ${formatDuration(cur.duration)}\n\n${ctx.SEP}\n\n` +
      (lines.length ? lines.join('\n\n') : 'Nothing else in the queue.') +
      (s.queue.tracks.length > 10 ? `\n\n» +${s.queue.tracks.length - 10} more` : '') +
      `\n\n${ctx.SEP}\n\n🔁 Loop: ${s.queue.loop} · 🔊 Volume: ${Math.round(s.volume * 100)}%`,
      { thumbnail: cur.thumbnail || undefined })] });
  },
};
