import { Events } from 'discord.js';
import { stickyShouldRepost, STICKY_MIN_INTERVAL_MS } from '../lib/moderation.js';

// Sticky embeds in #intro, #progress and #bump, reposted (debounced) as
// the channel moves so they always sit at the bottom. #bump sticky has
// heart emojis, spacing, blue masked links and NO footer.
// LOOP GUARD (solitary incident): ignore own messages, webhooks and ALL
// other bots except DISBOARD's bump reply, plus a per-channel cooldown —
// two sticky bots can never bounce each other forever.
export default {
  name: 'sticky',
  register(ctx) {
    this.ctx = ctx;
    this.timers = {};
    this.lastRefreshAt = {};
    ctx.client.on(Events.MessageCreate, (msg) => {
      if (!msg.guild) return;
      if (!ctx.isEnabled('sticky')) return;
      if (!stickyShouldRepost(
        { authorId: msg.author.id, authorBot: msg.author.bot, webhookId: msg.webhookId },
        ctx.client.user?.id, this.lastRefreshAt[msg.channel.id] || 0)) return;
      if (!this.payloadFor(msg.channel)) return;
      this.schedule(msg.channel);
    });
    ctx.client.once(Events.ClientReady, async (c) => {
      const guild = c.guilds.cache.get(ctx.config.guildId);
      if (!guild) return;
      const ch = ctx.channelOf(guild, 'bump');
      if (ch?.isTextBased()) this.schedule(ch, 2_000);
    });
  },
  payloadFor(channel) {
    const { config, SEP, channelId, embed } = this.ctx;
    if (channel.id === channelId(channel.guild, 'bump'))
      return { embeds: [embed(config.stickyBumpTitle, config.stickyBumpText, { footer: false })] };
    if (channel.id === channelId(channel.guild, 'intro'))
      return { embeds: [embed(null, config.stickyIntroText ||
        `${SEP}\n**Intro** · name · goal · current problem\n` +
        `Intros only here. hi/hello & discussion → #chat.\nNo ban for small mistakes, repeated rule-breaking will get action.\n${SEP}`)] };
    if (channel.id === channelId(channel.guild, 'progress'))
      return { embeds: [embed(null, config.stickyProgressText ||
        `${SEP}\n**Progress** · today's win · progress · setup · food\n` +
        `Post it. Support others — small wins count too.\n${SEP}`)] };
    return null;
  },
  schedule(channel, delay = 3_000) {
    // Cooldown: never repost more than once per STICKY_MIN_INTERVAL_MS.
    const wait = Math.max(delay,
      STICKY_MIN_INTERVAL_MS - (Date.now() - (this.lastRefreshAt?.[channel.id] || 0)));
    clearTimeout(this.timers[channel.id]);
    this.timers[channel.id] = setTimeout(() => this.refresh(channel), wait);
  },
  async refresh(channel) {
    const { getDb, save } = this.ctx;
    const payload = this.payloadFor(channel); if (!payload) return;
    this.lastRefreshAt ??= {};
    this.lastRefreshAt[channel.id] = Date.now();
    const db = getDb(), oldId = db.sticky[channel.id];
    const msg = await channel.send(payload).catch(() => null);
    if (!msg) return;
    db.sticky[channel.id] = msg.id; save();
    if (oldId && oldId !== msg.id) await channel.messages.delete(oldId).catch(() => {});
  },
  async onMessage() { return true; }, // real work in register() hook above
};
