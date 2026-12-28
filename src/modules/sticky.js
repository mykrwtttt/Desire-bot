import { Events } from 'discord.js';

// Sticky embeds in #intro, #progress and #bump, reposted (debounced) as
// the channel moves so they always sit at the bottom. #bump sticky has
// heart emojis, spacing, blue masked links and NO footer.
// Listens to bot messages too (DISBOARD bump replies) — index.js onMessage
// chain skips bots, so this module hooks MessageCreate itself.
export default {
  name: 'sticky',
  register(ctx) {
    this.ctx = ctx;
    this.timers = {};
    ctx.client.on(Events.MessageCreate, (msg) => {
      if (!msg.guild || msg.author.id === ctx.client.user?.id) return;
      if (!ctx.isEnabled('sticky')) return;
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
    clearTimeout(this.timers[channel.id]);
    this.timers[channel.id] = setTimeout(() => this.refresh(channel), delay);
  },
  async refresh(channel) {
    const { getDb, save } = this.ctx;
    const payload = this.payloadFor(channel); if (!payload) return;
    const db = getDb(), oldId = db.sticky[channel.id];
    const msg = await channel.send(payload).catch(() => null);
    if (!msg) return;
    db.sticky[channel.id] = msg.id; save();
    if (oldId && oldId !== msg.id) await channel.messages.delete(oldId).catch(() => {});
  },
  async onMessage() { return true; }, // real work in register() hook above
};
