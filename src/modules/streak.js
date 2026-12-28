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
    if (r.alreadyToday) return true; // ek din me ek hi streak reply
    await msg.reply({ embeds: [ctx.embed(`${streakFlame(r.count)} Day ${r.count}`,
      r.reset
        ? `Streak reset ho gaya, koi baat ni. 🤍\n\n**Day 1** se phir start — kal post karna, Day 2 banega.\n\n» Best streak: **${r.best} din**`
        : r.count === 1
          ? `Streak start ho gaya ${msg.author} 🤍\n\nKal phir progress post karna — **Day 2** banega.\n\n» Best streak: **${r.best} din**`
          : `**Day ${r.count}** complete ${msg.author} ${streakFlame(r.count)}\n\nKal phir aana — Day ${r.count + 1} tumhara wait kar rha hai.\n\n» Best streak: **${r.best} din**`,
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
        lines.join('\n') || 'Abhi koi streak ni hai. #progress me post karke Day 1 start karo. 🤍')] });
    }
    const target = interaction.options.getUser?.('user') || interaction.user;
    const raw = ctx.user(target.id).progressStreak || { count: 0, best: 0, lastDate: null };
    const today = istDateString();
    const s = { ...raw, count: effectiveStreak(raw, today) };
    return interaction.reply({ embeds: [ctx.embed(`${streakFlame(s.count)} ${target.username} · streak`,
      s.count
        ? `**Day ${s.count}** ${s.lastDate === today ? '(aaj ka ho gaya ✅)' : '(aaj #progress me post karna hai)'}\n\n» Best streak: **${s.best} din**\n\nRoz progress post karo, streak badhta rahega — koi limit ni.`
        : 'Abhi streak start ni hua.\n\n#progress me aaj ka win post karo — **Day 1** ban jayega. 🤍',
      { thumbnail: target.displayAvatarURL() })] });
  },
};
