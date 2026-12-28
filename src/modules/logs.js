import { Events } from 'discord.js';

// Split logs: message delete/edit -> #message-logs, voice -> #voice-logs.
// (Mod actions -> #mod-logs and join/leave -> #join-logs are routed at
// their call sites via ctx.log(..., 'mod' | 'join').)
const LOG_CHANNELS = ['logs', 'mod-logs', 'join-logs', 'message-logs', 'voice-logs', 'bot-logs', 'report', 'storage'];
const clip = (s, n = 900) => !s ? '*(empty / embed / attachment)*'
  : s.length > n ? s.slice(0, n) + '…' : s;
export default {
  name: 'logs',
  register(ctx) {
    const { client, logTo, channelId, isEnabled } = ctx;
    const isLogChannel = (msg) => LOG_CHANNELS.some(k =>
      msg.channel.id === channelId(msg.guild, k));
    client.on(Events.MessageDelete, async (msg) => {
      if (!msg.guild || !isEnabled('logs') || msg.author?.bot || isLogChannel(msg)) return;
      await logTo(msg.guild, 'message', 'message deleted',
        `» **Author:** ${msg.author ? `${msg.author.tag} (${msg.author.id})` : 'unknown'}\n` +
        `» **Channel:** <#${msg.channel.id}>\n\n${clip(msg.content)}`);
    });
    client.on(Events.MessageUpdate, async (oldMsg, newMsg) => {
      if (!newMsg.guild || !isEnabled('logs') || newMsg.author?.bot || isLogChannel(newMsg)) return;
      if (oldMsg.content === newMsg.content) return; // embed unfurl etc.
      await logTo(newMsg.guild, 'message', 'message edited',
        `» **Author:** ${newMsg.author.tag} (${newMsg.author.id})\n` +
        `» **Channel:** <#${newMsg.channel.id}> · [jump](${newMsg.url})\n\n` +
        `**Before**\n${clip(oldMsg.content, 450)}\n\n**After**\n${clip(newMsg.content, 450)}`);
    });
    client.on(Events.VoiceStateUpdate, async (oldS, newS) => {
      if (!isEnabled('logs') || !newS.member || newS.member.user.bot) return;
      const who = `» **${newS.member.user.tag}**`;
      if (!oldS.channelId && newS.channelId)
        await logTo(newS.guild, 'voice', 'voice joined', `${who}\n» <#${newS.channelId}>`);
      else if (oldS.channelId && !newS.channelId)
        await logTo(newS.guild, 'voice', 'voice left', `${who}\n» <#${oldS.channelId}>`);
      else if (oldS.channelId && newS.channelId && oldS.channelId !== newS.channelId)
        await logTo(newS.guild, 'voice', 'voice moved',
          `${who}\n» <#${oldS.channelId}> → <#${newS.channelId}>`);
    });
  },
};
