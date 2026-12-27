// Sticky embeds in the /setup intro + pic channels, reposted (debounced)
// as chat moves. Text owner /setup value sticky-intro / sticky-pic se
// badal sakta hai; khali ho to default text chalega.
export default {
  name: 'sticky',
  register(ctx) {
    this.ctx = ctx;
    this.timers = {};
  },
  textFor(channel) {
    const { config, SEP, channelId } = this.ctx;
    if (channel.id === channelId(channel.guild, 'intro'))
      return config.stickyIntroText ||
        `${SEP}\n**Intro** · name · goal · current problem\n` +
        `Intros only here. hi/hello & discussion → #chat.\nNo ban for small mistakes, repeated rule-breaking will get action.\n${SEP}`;
    if (channel.id === channelId(channel.guild, 'pic'))
      return config.stickyPicText ||
        `${SEP}\n**Pic** · today's win · progress · setup · food\n` +
        `Post it. Support others — small wins count too.\n${SEP}`;
    return null;
  },
  async refresh(channel) {
    const { getDb, save, embed } = this.ctx;
    const text = this.textFor(channel); if (!text) return;
    const db = getDb(), oldId = db.sticky[channel.id];
    const msg = await channel.send({ embeds: [embed(null, text)] }).catch(() => null);
    if (!msg) return;
    db.sticky[channel.id] = msg.id; save();
    if (oldId && oldId !== msg.id) await channel.messages.delete(oldId).catch(() => {});
  },
  async onMessage(msg) {
    if (!this.textFor(msg.channel)) return true;
    clearTimeout(this.timers[msg.channel.id]);
    this.timers[msg.channel.id] = setTimeout(() => this.refresh(msg.channel), 3_000);
    return true;
  },
};
