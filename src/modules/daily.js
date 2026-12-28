import { Events } from 'discord.js';
import { dailyForDate, istParts, shouldPostDaily } from '../lib/daily.js';
import { dailyAlreadyPosted } from '../lib/catchup.js';

// Daily post in #daily at 7:00 AM IST: quote + one small task, text embed.
// (Manga image cards cannot be generated inside the bot — text only.)
// Checks every minute + on boot, so a restart after 7 AM still posts once.
export default {
  name: 'daily',
  register(ctx) {
    this.ctx = ctx;
    const tick = () => this.maybePost().catch(e => console.error('daily:', e.message));
    ctx.client.once(Events.ClientReady, () => setTimeout(tick, 15_000));
    setInterval(tick, 60_000).unref?.();
  },
  async maybePost() {
    if (this.posting) return; this.posting = true;
    try { await this.postInner(); } finally { this.posting = false; }
  },
  async postInner() {
    const { client, config, channelOf, getDb, save, embed, SEP, isEnabled } = this.ctx;
    if (!isEnabled('daily') || !client.isReady()) return;
    const db = getDb();
    if (!shouldPostDaily(db.lastDailyPost, new Date(), config.dailyPostHourIST)) return;
    const guild = client.guilds.cache.get(config.guildId);
    const ch = guild && channelOf(guild, 'daily');
    if (!ch?.isTextBased()) return;
    const { date } = istParts();
    // History guard: data lost / fresh host must not double-post today.
    const hist = await ch.messages.fetch({ limit: 30 }).catch(() => null);
    if (hist && dailyAlreadyPosted([...hist.values()], client.user.id, date)) {
      db.lastDailyPost = date; save(); return;
    }
    const { quote, task } = dailyForDate(date);
    const msg = await ch.send({ allowedMentions: { parse: [] },
      embeds: [embed('daily',
        `${SEP}\n\n**${quote}**\n\n${SEP}\n\n🎯 **Today's small task**\n\n${task}\n\n${SEP}\n\n` +
        `» React when done.\n\n» Reply in the thread with your goal.\n\n${SEP}`)],
      components: this.ctx.buttons && this.ctx.channelButtons
        ? this.ctx.buttons(this.ctx.channelButtons(guild,
            [['Post progress', 'progress'], ['Find a partner', 'partner']])) : [],
    }).catch(() => null);
    if (msg) {
      db.lastDailyPost = date; save();
      await msg.startThread({ name: `daily goal — ${date}` }).catch(() => {});
    }
  },
};
