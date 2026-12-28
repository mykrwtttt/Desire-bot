import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { PermissionFlagsBits } from 'discord.js';
import {
  joinVoiceChannel, createAudioPlayer, createAudioResource, StreamType,
  AudioPlayerStatus, VoiceConnectionStatus, NoSubscriberBehavior, entersState,
  getVoiceConnection,
} from '@discordjs/voice';
import { GuildQueue, formatDuration } from '../lib/queue.js';
import { parseQuery, ytdlpTarget, tracksFromInfo } from '../lib/musicQuery.js';
import { progressBar } from '../lib/ui.js';

// Real music, kept light for HostMyBot free (256MB RAM / 50% CPU):
//   extractor = yt-dlp binary (youtube-dl-exec downloads it on npm install;
//               YTDLP_PATH env or a system yt-dlp also work)
//   voice     = @discordjs/voice + opusscript (wasm, no native build)
//   transcode = ffmpeg-static, found automatically by prism-media
// No discord-player / play-dl: heavier, and play-dl's YouTube stream is
// currently broken. One queue per guild; bot joins the user's voice channel,
// or the /setup lounge channel when the user is not in voice.
// The /setup focus channel stays silent (no music).

// YouTube bot-check ('Sign in to confirm you're not a bot') hits datacenter
// IPs (GitHub Actions). No cookies. Ladder: clients that often need no PO
// token, rotated on bot-check; optional bgutil PO-token provider via
// POT_PROVIDER_URL env; final fallback = same title on SoundCloud, so the
// user hears music either way. Hard-flagged IPs may still block YouTube.
const YT_CLIENTS = ['android_vr', 'tv_downgraded', 'web_embedded', 'default'];
const isBotCheck = (e) => /sign in to confirm|not a bot|po token|bot-check/i.test(String(e || ''));
function ytArgs(client) {
  const args = ['--js-runtimes', 'node'];
  if (client && client !== 'default')
    args.push('--extractor-args', `youtube:player_client=${client}`);
  if (process.env.POT_PROVIDER_URL)
    args.push('--extractor-args',
      `youtubepot-bgutilhttp:base_url=${process.env.POT_PROVIDER_URL}`);
  return args;
}
function ytdlpBin(config) {
  if (config.ytdlpPath) return config.ytdlpPath;
  if (existsSync('bin/yt-dlp-standalone')) return 'bin/yt-dlp-standalone';
  const bundled = 'node_modules/youtube-dl-exec/bin/yt-dlp';
  return existsSync(bundled) ? bundled : 'yt-dlp';
}
// Resolve a query/URL to tracks via yt-dlp JSON (search or playlist, capped).
async function resolveTracks(config, parsed, requestedBy) {
  let lastErr;
  for (const client of YT_CLIENTS) {
    try { return await resolveOnce(config, parsed, requestedBy, client); }
    catch (e) { lastErr = e; if (!isBotCheck(e.message)) throw e; }
  }
  throw lastErr;
}
function resolveOnce(config, parsed, requestedBy, client) {
  return new Promise((resolve, reject) => {
    const args = ['--dump-single-json', '--flat-playlist', '--playlist-end', '50', '--retries', '3',
      '--no-warnings', '--quiet', ...ytArgs(client), ytdlpTarget(parsed)];
    const proc = spawn(ytdlpBin(config), args);
    let out = '', err = '';
    const timer = setTimeout(() => { proc.kill('SIGKILL'); reject(new Error('search timeout')); }, 30_000);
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

// Professional now-playing card.
function trackEmbed(ctx, s, title = '🎧 now playing') {
  const t = s.queue.current; if (!t) return ctx.embed(title, 'Queue khali hai.');
  const elapsed = s.startedAt ? Math.floor((Date.now() - s.startedAt) / 1000) : 0;
  const bar = t.duration ? `${progressBar(Math.min(elapsed, t.duration), t.duration, 14)}` : '';
  return ctx.embed(title,
    `**[${t.title}](${t.url})**\n\n${bar ? `${bar}\n\n` : ''}${ctx.SEP}`,
    { thumbnail: t.thumbnail || undefined, fields: [
      { name: '⏱️ Duration', value: formatDuration(t.duration), inline: true },
      { name: '🔊 Volume', value: `${Math.round(s.volume * 100)}%`, inline: true },
      { name: '📋 Queue', value: s.queue.tracks.length ? `${s.queue.tracks.length} song(s) next` : 'empty', inline: true },
      { name: '🤍 Requested by', value: t.requestedBy ? `<@${t.requestedBy}>` : 'Desire', inline: true },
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
    s.idleTimer = setTimeout(() => destroySession(guildId), ctx.config.musicIdleLeaveSec * 1000);
    return;
  }
  clearTimeout(s.idleTimer); killProc(s);
  const client = YT_CLIENTS[Math.min(s.ytClientIdx || 0, YT_CLIENTS.length - 1)];
  const proc = spawn(ytdlpBin(ctx.config),
    ['-f', 'bestaudio/best', '-o', '-', '--no-playlist', '--no-warnings', '--quiet', '--retries', '3',
     ...ytArgs(client), track.url]);
  s.proc = proc;
  let err = '';
  s.streamError = null; s.streamBytes = 0;
  proc.stderr.on('data', d => { err = (err + d).slice(-500); });
  proc.stdout.on('data', d => { s.streamBytes += d.length; });
  proc.on('error', e => { s.streamError = e.message; console.error('yt-dlp spawn failed:', e.message); });
  proc.on('close', async code => {
    if (code !== 0 && s.streamBytes === 0) {
      const why = err.trim().split('\n').pop() || `yt-dlp exit ${code}`;
      // Rotate YouTube client on bot-check, then SoundCloud fallback.
      if (track.source === 'youtube' && isBotCheck(why) &&
          (s.ytClientIdx || 0) < YT_CLIENTS.length - 1) {
        s.ytClientIdx = (s.ytClientIdx || 0) + 1;
        console.error(`music bot-check, trying client ${YT_CLIENTS[s.ytClientIdx]}`);
        return playCurrent(guildId, ctx);
      }
      if (track.source === 'youtube' && !track.fallbackTried) {
        track.fallbackTried = true;
        try {
          const alt = await resolveTracks(ctx.config,
            { kind: 'search', source: 'soundcloud', target: track.title }, track.requestedBy);
          if (alt.length) {
            s.queue.current = { ...alt[0], fallbackFrom: track.title };
            s.ytClientIdx = 0;
            s.textChannel?.send({ embeds: [ctx.embed('🎧 YouTube blocked',
              `YouTube ne server ko bot-check me roka.\n\n**${alt[0].title}** SoundCloud se baja rha hu 🤍`)] }).catch(() => {});
            return playCurrent(guildId, ctx);
          }
        } catch {}
      }
      s.streamError = why;
      console.error('music stream failed:', why);
      ctx.log?.(s.guild, '🎧 music stream failed', `» ${track.title}\n» ${why}`, 'bot').catch?.(() => {});
      s.textChannel?.send({ embeds: [ctx.embed('🎧 music stream failed',
        `**${track.title}** play ni ho paya. 🤍\n\nDusra song ya SoundCloud try karo.`)] }).catch(() => {});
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
  if (!target) return { error: 'voice channel me aao, ya owner /setup channel lounge set kare' };
  if (target.id === ctx.channelId(guild, 'focus'))
    return { error: 'focus silent hai, music lounge me chalega' };
  const me = guild.members.me;
  const perms = target.permissionsFor(me);
  if (!perms?.has([PermissionFlagsBits.Connect, PermissionFlagsBits.Speak]))
    return { error: `mujhe ${target} me Connect + Speak permission chahiye` };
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
    if (s?.queue.current) return { error: `music already <#${existing.joinConfig.channelId}> me chal rha hai, wahi aao` };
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

export default {
  name: 'music',
  commands: ['music', 'play', 'skip', 'stop', 'queue', 'pause', 'resume', 'volume'],
  // Leave when the voice channel empties of humans (60s grace).
  async onVoiceState(oldState, newState, ctx) {
    const guildId = (newState.guild || oldState.guild).id;
    const s = sessions.get(guildId); if (!s?.connection) return;
    const channelId = s.connection.joinConfig.channelId;
    const channel = (newState.guild || oldState.guild).channels.cache.get(channelId);
    const humans = channel ? channel.members.filter(m => !m.user.bot).size : 0;
    clearTimeout(s.emptyTimer);
    if (humans === 0) s.emptyTimer = setTimeout(() => destroySession(guildId), 60_000);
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
      deferReply: async () => { deferred = await msg.channel.send({ embeds: [ctx.embed('🎧 music', 'Dhoondh rha hu…')] }).catch(() => null); },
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
    const sub = interaction.commandName === 'music'
      ? interaction.options.getSubcommand() : interaction.commandName;
    const guildId = interaction.guild.id;
    const s = getSession(guildId, ctx);
    const reply = (content) => interaction.reply({ ephemeral: true,
      embeds: [ctx.embed('🎧 music', content)] });

    if (sub === 'play') {
      const parsed = parseQuery(interaction.options.getString('query', true),
        interaction.options.getString('source'));
      if (parsed.kind === 'empty') return reply('song ka naam ya link do');
      await interaction.deferReply();
      let tracks;
      try { tracks = await resolveTracks(ctx.config, parsed, interaction.user.id); }
      catch (e) {
        console.error('music resolve failed:', e.message);
        if (parsed.source !== 'soundcloud') {
          tracks = await resolveTracks(ctx.config,
            { kind: 'search', source: 'soundcloud', target: parsed.target }, interaction.user.id)
            .catch(() => null);
          if (tracks?.length)
            await interaction.followUp?.({ embeds: [ctx.embed('🎧 YouTube blocked',
              'YouTube ne server ko bot-check me roka. SoundCloud se baja rha hu 🤍')] }).catch(() => {});
        }
        if (!tracks?.length)
          return interaction.editReply({ embeds: [ctx.embed('🎧 music', 'Song ni mila / search fail. Naam badal ke ya link deke try karo.')] });
      }
      // Search: play the first hit. URL/playlist: queue everything found.
      if (parsed.kind === 'search') tracks = tracks.slice(0, 1);
      if (!tracks.length) return interaction.editReply({ embeds: [ctx.embed('🎧 music', 'Kuch ni mila, dusra naam try karo.')] });
      const joined = await ensureConnection(interaction, ctx).catch(e => ({ error: e.message }));
      if (joined.error) return interaction.editReply({ embeds: [ctx.embed('🎧 music', joined.error)] });
      s.connection = joined.connection; s.textChannel = interaction.channel; s.guild = interaction.guild;
      joined.connection.subscribe(s.player);
      const wasPlaying = !!s.queue.current;
      const accepted = s.queue.add(tracks);
      if (!accepted) return interaction.editReply({ embeds: [ctx.embed('🎧 music', 'Queue full hai, pehle kuch khatam hone do.')] });
      if (!wasPlaying) {
        s.queue.next(); playCurrent(guildId, ctx);
        // Only claim 'playing' once audio actually starts / bytes flow.
        const started = await Promise.race([
          entersState(s.player, AudioPlayerStatus.Playing, 45_000).then(() => true).catch(() => false),
          new Promise(r => setTimeout(() => r(s.streamBytes > 0), 45_000)),
        ]);
        if (!started || s.streamError) {
          const why = s.streamError || 'audio start ni hua (stream timeout)';
          ctx.log?.(interaction.guild, '🎧 music failed', `» ${tracks[0].title}\n» ${why}`, 'bot').catch?.(() => {});
          return interaction.editReply({ embeds: [ctx.embed('🎧 playing ni ho paya',
            `YouTube server IP ko bot-check me rok sakta hai. 🤍\n\nDusra song/link ya SoundCloud try karo.`)] });
        }
      }
      if (!wasPlaying) { if (s.queue.current) s.queue.current.announced = true; return interaction.editReply({ embeds: [trackEmbed(ctx, s)] }); }
      const first = tracks[0];
      const pos = s.queue.tracks.length - accepted + 1;
      return interaction.editReply({ embeds: [ctx.embed('🎧 queued',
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
      return reply(`Joined ${joined.channel} 🎧\n\n\`/play <song>\` karo.`);
    }
    if (sub === 'pause') {
      if (!s.queue.current) return reply('kuch play ni ho rha');
      s.player.pause(); return reply('⏸️ Paused. `/resume` se chalega.');
    }
    if (sub === 'resume') {
      if (!s.queue.current) return reply('kuch play ni ho rha');
      s.player.unpause(); return reply('▶️ Resumed.');
    }
    if (sub === 'skip') {
      if (!s.queue.current) return reply('kuch play ni ho rha');
      const skipped = s.queue.current.title;
      killProc(s); s.queue.skip(); playCurrent(guildId, ctx);
      return reply(`⏭️ Skipped: **${skipped}**`);
    }
    if (sub === 'stop' || sub === 'leave') {
      destroySession(guildId);
      return reply(sub === 'stop' ? '⏹️ Music band, queue clear.' : '👋 Voice se nikal gaya.');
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
    if (sub === 'shuffle') { s.queue.shuffle(); return reply('🔀 Queue shuffle ho gayi.'); }
    if (sub === 'remove') {
      const removed = s.queue.remove(interaction.options.getInteger('position', true));
      return reply(removed ? `🗑️ Removed: **${removed.title}**` : 'Us position pe kuch ni hai.');
    }
    // queue / nowplaying
    const cur = s.queue.current;
    if (!cur) return reply('Queue khali hai. `/play <song>` karo 🎧');
    const lines = s.queue.tracks.slice(0, 10)
      .map((t, i) => `${i + 1}. ${t.title} · ${formatDuration(t.duration)}`);
    if (sub === 'nowplaying')
      return interaction.reply({ embeds: [trackEmbed(ctx, s)] });
    return interaction.reply({ embeds: [ctx.embed('🎧 queue',
      `**Now:** [${cur.title}](${cur.url}) · ${formatDuration(cur.duration)}\n\n${ctx.SEP}\n\n` +
      (lines.length ? lines.join('\n\n') : 'Queue me aur kuch ni hai.') +
      (s.queue.tracks.length > 10 ? `\n\n» +${s.queue.tracks.length - 10} more` : '') +
      `\n\n${ctx.SEP}\n\n🔁 Loop: ${s.queue.loop} · 🔊 Volume: ${Math.round(s.volume * 100)}%`,
      { thumbnail: cur.thumbnail || undefined })] });
  },
};
