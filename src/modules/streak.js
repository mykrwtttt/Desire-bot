import { nextProgressStreak, streakFlame, effectiveStreak } from '../lib/streak.js';
import { istDateString } from '../lib/social.js';

// #progress snap-streak: post progress -> bot replies Day N embed.
// Consecutive IST days, unlimited. /streak, /streak leaderboard.
export default {
  name: 'streak',
  commands: ['streak'],
  async onMessage(msg, ctx) {
    if (msg.channel.id !== ctx.channelId(msg.guild, 'progress')) return true;
    const rec = ctx.user(msg.author.id);
    const r = nextProgressStreak(rec, istDateString(msg.createdAt));
    rec.progressStreak = { count: r.count, lastDate: r.lastDate, best: r.best };
    ctx.save();
    if (r.alreadyToday) return true; // one streak reply per day
    await msg.reply({ embeds: [ctx.embed(`${streakFlame(r.count)} Day ${r.count}`,
      r.reset
        ? `Your streak reset, and that is okay. 🤍\n\nStarting again from **Day 1** — post tomorrow to reach Day 2.\n\n» Best streak: **${r.best} days**`
        : r.count === 1
          ? `Your streak has started ${msg.author} 🤍\n\nPost your progress again tomorrow — that makes **Day 2**.\n\n» Best streak: **${r.best} days**`
          : `**Day ${r.count}** complete ${msg.author} ${streakFlame(r.count)}\n\nCome back tomorrow — Day ${r.count + 1} is waiting for you.\n\n» Best streak: **${r.best} days**`,
      { thumbnail: msg.author.displayAvatarURL() })] }).catch(() => {});
    return true;
  },
  async onCommand(interaction, ctx) {
    const sub = interaction.options.getSubcommand?.() || 'show';
    const db = ctx.getDb();
    if (sub === 'leaderboard') {
      const sorted = Object.entries(db.users)
        .map(([uid, r]) => ({ uid, s: r.progressStreak || { count: 0, best: 0 } }))
        .map(x => ({ ...x, eff: effectiveStreak(x.s, istDateString()) })).filter(x => x.eff > 0).sort((a, b) => b.eff - a.eff || (b.s.best||0)-(a.s.best||0)).slice(0, 10);
      const medals = ['🥇', '🥈', '🥉'];
      const lines = await Promise.all(sorted.map(async (x, i) => {
        const u = await ctx.client.users.fetch(x.uid).catch(() => null);
        return `${medals[i] || `**${i + 1}.**`} ${u ? u.username : `<@${x.uid}>`} — ${streakFlame(x.eff)} Day ${x.eff} · best ${x.s.best}`;
      }));
      return interaction.reply({ embeds: [ctx.embed('🔥 streak leaderboard',
        lines.join('\n') || 'No streaks yet. Post in #progress to start Day 1. 🤍')] });
    }
    const target = interaction.options.getUser?.('user') || interaction.user;
    const raw = ctx.user(target.id).progressStreak || { count: 0, best: 0, lastDate: null };
    const today = istDateString();
    const s = { ...raw, count: effectiveStreak(raw, today) };
    return interaction.reply({ embeds: [ctx.embed(`${streakFlame(s.count)} ${target.username} · streak`,
      s.count
        ? `**Day ${s.count}** ${s.lastDate === today ? '(done for today ✅)' : '(post in #progress today)'}\n\n» Best streak: **${s.best} days**\n\nPost your progress every day and the streak keeps growing — there is no limit.`
        : 'Your streak has not started yet.\n\nPost today\'s win in #progress — that makes **Day 1**. 🤍',
      { thumbnail: target.displayAvatarURL() })] });
  },
};
