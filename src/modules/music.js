import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { PermissionFlagsBits } from 'discord.js';
import {
  joinVoiceChannel, createAudioPlayer, createAudioResource, StreamType,
  AudioPlayerStatus, VoiceConnectionStatus, NoSubscriberBehavior, entersState,
  getVoiceConnection,
} from '@discordjs/voice';
import { GuildQueue, formatDuration } from '../lib/queue.js';
import { parseQuery, ytdlpTarget, tracksFromInfo, searchVariants, autocompleteChoices, audiusTrack, mergeTracks } from '../lib/musicQuery.js';
import { Readable } from 'node:stream';
import { musicFailText } from '../lib/ytdlp.js';
import { ytdlpCommand, pipEnv } from '../lib/ytdlpBin.js';
import { progressBar } from '../lib/ui.js';

// Music sources (YouTube removed): SoundCloud full public catalog +
// Audius public API merged for search/autocomplete (broader library),
// SoundCloud/Audius/Bandcamp/Mixcloud links play directly. yt-dlp extractor
// engine. One queue per guild; focus stays silent.
// Verified resolver: standalone (smoke-checked) > pip module >
// bundled zipapp. A corrupt standalone is quarantined, never retried.
const ytdlpSpawn = (config, args) => {
  const c = ytdlpCommand(config);
  return spawn(c.cmd, [...c.prefix, ...args],
    { env: c.kind === 'pip' ? pipEnv() : process.env });
};
// Resolve a query/URL to tracks via yt-dlp JSON (search or playlist, capped).
async function resolveTracks(config, parsed, requestedBy) {
  if (parsed.kind === 'url') return resolveSoundCloud(config, parsed, requestedBy);
  const [sc, au] = await Promise.all([
    resolveSoundCloud(config, parsed, requestedBy).catch(() => []),
    resolveAudius(parsed.target, requestedBy).catch(() => []),
  ]);
  const out = mergeTracks(sc, au);
  if (!out.length) throw new Error('nothing found');
  return out;
}
async function resolveAudius(query, requestedBy) {
  const r = await fetch(`https://api.audius.co/v1/tracks/search?query=${encodeURIComponent(query)}&app_name=Desire`,
    { signal: AbortSignal.timeout(8000) });
  if (!r.ok) return [];
  const j = await r.json();
  return (j.data || []).map(t => audiusTrack(t, requestedBy)).filter(Boolean);
}
function resolveOnce(config, parsed, requestedBy) {
  return new Promise((resolve, reject) => {
    const args = ['--dump-single-json', '--flat-playlist', '--playlist-end', '50', '--retries', '3',
      '--no-warnings', '--quiet', ytdlpTarget(parsed)];
    const proc = ytdlpSpawn(config, args);
    let out = '', err = '';
    const timer = setTimeout(() => { proc.kill('SIGKILL'); reject(new Error('search timeout')); }, 20_000);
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
  if (parsed.kind === 'url') return resolveOnce(config, parsed, requestedBy);
  const seen = new Set(); const out = [];
  for (const q of searchVariants(parsed.target)) {
    const tracks = await resolveOnce(config,
      { kind: 'search', source: 'soundcloud', target: q }, requestedBy)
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
  const [sc, au] = await Promise.all([
    resolveOnce(config, { kind: 'search', source: 'soundcloud', target: query }, null).catch(() => []),
    resolveAudius(query, null).catch(() => []),
  ]);
  const tracks = mergeTracks(sc, au);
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
      { name: '🎙️ Source', value: { soundcloud: 'SoundCloud', audius: 'Audius', bandcamp: 'Bandcamp', mixcloud: 'Mixcloud' }[t.source] || 'SoundCloud', inline: true },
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
  if (track.streamUrl) return playDirect(guildId, ctx, track);
  const proc = ytdlpSpawn(ctx.config,
    ['-f', 'bestaudio/best', '-o', '-', '--no-playlist', '--no-warnings', '--quiet', '--retries', '3', track.url]);
  s.proc = proc;
  let err = '';
  s.streamError = null; s.streamBytes = 0;
  proc.stderr.on('data', d => { err = (err + d).slice(-500); });
  proc.stdout.on('data', d => { s.streamBytes += d.length; });
  proc.on('error', e => { s.streamError = e.message; console.error('yt-dlp spawn failed:', e.message); });
  proc.on('close', code => {
    if (code !== 0 && s.streamBytes === 0) {
      const why = err.trim().split('\n').pop() || `yt-dlp exit ${code}`;
      if (tryAlternate(guildId, ctx, why)) return;
      s.streamError = why;
      console.error('music stream failed:', why);
      ctx.log?.(s.guild, '🎧 music stream failed', `» ${track.title}
» ${why}`, 'bot').catch?.(() => {});
      s.textChannel?.send({ embeds: [ctx.embed('could not play',
        `**${track.title}**

${musicFailText()}`)] }).catch(() => {});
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
// Stream failed with 0 bytes (Go+ preview, dead upload): swap in the
// next search hit instead of dying silent. Max 3 alternates.
function tryAlternate(guildId, ctx, why) {
  const s = sessions.get(guildId);
  const alt = s?.alternates?.shift();
  if (!alt || !s.queue.current) return false;
  console.error(`music stream failed (${why}), trying alternate: ${alt.title}`);
  ctx.log?.(s.guild, '🎧 music alternate', `» ${why}\n» trying: ${alt.title}`, 'bot').catch?.(() => {});
  s.queue.current = alt; s.streamError = null;
  playCurrent(guildId, ctx);
  return true;
}
async function playDirect(guildId, ctx, track) {
  const s = sessions.get(guildId); if (!s) return;
  s.streamError = null; s.streamBytes = 0;
  try {
    const r = await fetch(track.streamUrl, { signal: AbortSignal.timeout(20000) });
    if (!r.ok || !r.body) throw new Error(`stream HTTP ${r.status}`);
    const stream = Readable.fromWeb(r.body);
    stream.on('data', d => { s.streamBytes += d.length; });
    stream.on('error', e => { if (!s.streamBytes) tryAlternate(guildId, ctx, e.message); });
    const resource = createAudioResource(stream, {
      inputType: StreamType.Arbitrary, metadata: track, inlineVolume: true });
    resource.volume?.setVolume(s.volume);
    s.resource = resource; s.startedAt = Date.now();
    resource.playStream.on('error', e => console.error('music stream error:', e.message));
    s.player.play(resource);
    entersState(s.player, AudioPlayerStatus.Playing, 60_000).then(() => {
      if (track.announced || s.queue.current !== track) return;
      track.announced = true;
      s.textChannel?.send({ embeds: [trackEmbed(ctx, s)] }).catch(() => {});
    }).catch(() => {});
  } catch (e) {
    if (!tryAlternate(guildId, ctx, e.message)) {
      s.streamError = e.message;
      s.textChannel?.send({ embeds: [ctx.embed('could not play',
        `**${track.title}**\n\n${musicFailText()}`)] }).catch(() => {});
    }
  }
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

// Startup self-test: SoundCloud catalog search must return tracks.
async function selfTest(ctx, log) {
  try {
    const tracks = await resolveTracks(ctx.config,
      { kind: 'search', source: 'soundcloud', target: 'lofi' }, null);
    // Real stream check: first track must actually deliver audio bytes.
    const bytes = await new Promise((resolve) => {
      const proc = ytdlpSpawn(ctx.config, ['-f', 'bestaudio/best', '-o', '-',
        '--no-playlist', '--no-warnings', '--quiet', tracks[0].url]);
      let n = 0; const done = () => { try { proc.kill('SIGKILL'); } catch {} resolve(n); };
      const t = setTimeout(done, 30_000);
      proc.stdout.on('data', d => { n += d.length; if (n >= 65536) { clearTimeout(t); done(); } });
      proc.on('error', () => { clearTimeout(t); resolve(0); });
      proc.on('close', () => { clearTimeout(t); resolve(n); });
    });
    if (!bytes) throw new Error('search OK but stream delivered 0 bytes');
    log('music self-test passed', `» search OK · ${tracks.length} track(s) · stream OK (${bytes} bytes)`);
    return true;
  } catch (e) {
    log('music self-test failed', `» ${e.message}`);
    return false;
  }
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
  // Startup: extractor check + SoundCloud self-test (non-fatal).
  register(ctx) {
    const log = (title, desc) => {
      console.error(title, desc);
      const guild = ctx.client.guilds?.cache.get(ctx.config.guildId) || ctx.client.guilds?.cache.first();
      if (guild) ctx.log(guild, title, desc, 'bot').catch(() => {});
    };
    const boot = () => { ytdlpCommand(ctx.config, log);
      if (ctx.config.music247) setTimeout(() => joinLounge247(ctx, log).catch(() => {}), 5_000);
      selfTest(ctx, log).catch(() => {}); };
    if (ctx.client.isReady?.()) boot();
    else ctx.client.once('ready', boot);
  },
  commands: ['play', 'skip', 'stop', 'queue', 'pause', 'resume', 'volume', '247', 'nowplaying', 'loop', 'shuffle'],
  // /play typing suggestions: SoundCloud catalog search, pick to play
  // exactly that track. Links get no suggestions.
  async onAutocomplete(interaction, ctx) {
    const focused = interaction.options.getFocused(true);
    const q = (focused.value || '').trim();
    if (focused.name !== 'query' || q.length < 2 || /^https?:\/\//i.test(q) || /^(yt|youtube):/i.test(q))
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
      if (parsed.kind === 'empty') return reply('Give me a song name or a SoundCloud / Audius link.');
      if (parsed.kind === 'unsupported')
        return reply('Share a song name, or a SoundCloud / Audius / Bandcamp link.');
      await interaction.deferReply();
      let tracks;
      try { tracks = await resolveTracks(ctx.config, parsed, interaction.user.id); }
      catch (e) {
        console.error('music resolve failed:', e.message);
        ctx.log?.(interaction.guild, '🎧 music search failed',
          `» ${parsed.target}\n» ${e.message}`, 'bot').catch?.(() => {});
        return interaction.editReply({ embeds: [ctx.embed('could not play',
          musicFailText())] });
      }
      // Search: play the first hit. URL/playlist: queue everything found.
      if (parsed.kind === 'search') { s.alternates = tracks.slice(1, 4); tracks = tracks.slice(0, 1); }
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
            musicFailText())] });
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
