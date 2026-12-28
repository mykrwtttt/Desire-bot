import { needsTranslation, translateToEnglish, buildTranslatedContent } from '../lib/translate.js';

// #chat auto-translate: non-English / mixed messages are deleted and
// reposted through a webhook with the same username + avatar, original
// first and the English translation below it. Pure English is ignored.
// Loop guard: index.js already drops bot/webhook messages.
const hooks = new Map(); // channelId -> webhook

async function webhookFor(channel, client) {
  if (hooks.has(channel.id)) return hooks.get(channel.id);
  const existing = await channel.fetchWebhooks().catch(() => null);
  let hook = existing?.find(w => w.owner?.id === client.user.id && w.name === 'Desire Translate')
    || existing?.find(w => w.owner?.id === client.user.id && w.token);
  if (!hook) hook = await channel.createWebhook({ name: 'Desire Translate', reason: 'auto-translate repost' }).catch(() => null);
  if (hook) hooks.set(channel.id, hook);
  return hook;
}

export default {
  name: 'translate',
  async onMessage(msg, ctx) {
    if (msg.author.bot || msg.webhookId || !msg.guild) return true;
    if (msg.channel.id !== ctx.channelId(msg.guild, 'chat')) return true;
    if (!msg.content?.trim() || !needsTranslation(msg.content)) return true;
    const translation = await translateToEnglish(msg.content).catch(() => null);
    if (!translation || translation.trim().toLowerCase() === msg.content.trim().toLowerCase()) return true;
    const hook = await webhookFor(msg.channel, ctx.client).catch(() => null);
    if (!hook) return true; // no webhook permission: leave original alone
    const files = [...msg.attachments.values()].map(a => ({ attachment: a.url, name: a.name || undefined }));
    const sent = await hook.send({
      content: buildTranslatedContent(msg.content, translation),
      username: (msg.member?.displayName || msg.author.username).slice(0, 80),
      avatarURL: msg.author.displayAvatarURL(),
      files,
      allowedMentions: { parse: [] }, // mentions render, nobody gets re-pinged
    }).catch(() => null);
    if (!sent) return true; // repost failed: keep original
    await msg.delete().catch(() => {});
    return true;
  },
};
