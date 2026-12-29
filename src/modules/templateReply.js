// Template replies only — AI chat feature removed (da, 2026-12-29).
// No signals, no external brain: fixed conditions, fixed text.
// 1. Reply to the welcome message -> welcome template.
// 2. @Desire mention or reply to any bot message -> AI-removed template.
// Per-user cooldown so it can never spam.
const lastReply = new Map(); // userId -> ts
const COOLDOWN_MS = 60_000;

export default {
  name: 'templateReply',
  async onMessage(msg, ctx) {
    const me = msg.client.user.id;
    const mentioned = msg.mentions.users.has(me);
    let ref = null;
    if (msg.reference?.messageId)
      ref = await msg.channel.messages.fetch(msg.reference.messageId).catch(() => null);
    const replyToBot = !!ref && ref.author.id === me;
    if (!mentioned && !replyToBot) return;
    const now = Date.now();
    if (now - (lastReply.get(msg.author.id) || 0) < COOLDOWN_MS) return;
    lastReply.set(msg.author.id, now);
    for (const [id, ts] of lastReply) if (now - ts > 3_600_000) lastReply.delete(id);

    const isWelcomeReply = replyToBot && /welcome to the server\s*$/.test(ref.content || '');
    const intro = ctx.channelId?.(msg.guild, 'intro');
    const text = isWelcomeReply
      ? `welcomeee\nintroduce yourself in ${intro ? `<#${intro}>` : '#intro'}\nwhat are you working on rn?`
      : `AI chat feature hat chuka hai\nmain ab bas bot hu\ncommands ke liye /help use karo`;
    await msg.reply({ content: text, allowedMentions: { parse: [], repliedUser: false } })
      .catch(() => {});
  },
};
