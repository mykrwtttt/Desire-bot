import { Events } from 'discord.js';
import { KEPT_LOG_CHANNELS } from '../lib/logs.js';
import { isTicketChannel } from '../lib/stateless.js';

// Clean split logs, one event = one log message:
//   message delete/edit -> #message-logs only
//   voice join/leave/move -> #voice-logs only
// Mod actions (ban/timeout/automod/ticket summaries) -> #mod-logs at
// their call sites, join/leave -> #join-logs, bot/setup/errors ->
// #bot-logs. Nothing is duplicated across channels: automod and purge
// deletions are marked in shared guards so they never also land here.
const clip = (s, n = 900) => !s ? '*(empty / embed / attachment)*'
  : s.length > n ? s.slice(0, n) + '…' : s;
// Mentions in logged content stay text, never ping.
const safe = (s) => String(s ?? '')
  .replace(/<@[!&]?\d+>/g, '@mention').replace(/@(everyone|here)\b/g, '@ $1');
export default {
  name: 'logs',
  register(ctx) {
    const { client, logTo, channelId, isEnabled } = ctx;
    // Never log the staff channels themselves (kept logs, transcripts,
    // storage) or ticket chats (those are saved as transcripts).
    const isStaffChannel = (msg) =>
      KEPT_LOG_CHANNELS.some(k => msg.channel.id === channelId(msg.guild, k)) ||
      isTicketChannel(msg.channel);
    client.on(Events.MessageDelete, async (msg) => {
      if (!msg.guild || !isEnabled('logs') || msg.author?.bot || isStaffChannel(msg)) return;
      // Automod/purge already logged this once in #mod-logs.
      if (ctx.automodDeletes?.consume(msg.id)) return;
      if (ctx.purgeDeletes?.consume(msg.id)) return;
      await logTo(msg.guild, 'message', 'message deleted',
        `» **Author:** ${msg.author ? `${msg.author.tag} (${msg.author.id})` : 'unknown'}\n\n` +
        `» **Channel:** <#${msg.channel.id}>\n\n${safe(clip(msg.content))}`);
    });
    client.on(Events.MessageUpdate, async (oldMsg, newMsg) => {
      if (!newMsg.guild || !isEnabled('logs') || newMsg.author?.bot || isStaffChannel(newMsg)) return;
      if (oldMsg.content === newMsg.content) return; // embed unfurl etc.
      await logTo(newMsg.guild, 'message', 'message edited',
        `» **Author:** ${newMsg.author.tag} (${newMsg.author.id})\n\n` +
        `» **Channel:** <#${newMsg.channel.id}> · [jump to message](${newMsg.url})\n\n` +
        `**Before**\n\n${safe(clip(oldMsg.content, 450))}\n\n` +
        `**After**\n\n${safe(clip(newMsg.content, 450))}`);
    });
    client.on(Events.VoiceStateUpdate, async (oldS, newS) => {
      if (!isEnabled('logs') || !newS.member || newS.member.user.bot) return;
      const who = `» **Member:** ${newS.member.user.tag}`;
      if (!oldS.channelId && newS.channelId)
        await logTo(newS.guild, 'voice', 'voice joined', `${who}\n\n» **Channel:** <#${newS.channelId}>`);
      else if (oldS.channelId && !newS.channelId)
        await logTo(newS.guild, 'voice', 'voice left', `${who}\n\n» **Channel:** <#${oldS.channelId}>`);
      else if (oldS.channelId && newS.channelId && oldS.channelId !== newS.channelId)
        await logTo(newS.guild, 'voice', 'voice moved',
          `${who}\n\n» **From:** <#${oldS.channelId}>\n\n» **To:** <#${newS.channelId}>`);
    });
  },
};
