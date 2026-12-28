import { nextProgressStreak, streakFlame, effectiveStreak } from '../lib/streak.js';
import { istDateString } from '../lib/social.js';
import { isMeaningful, contentHash } from '../lib/anticheat.js';

// Activity streak: real activity only — #progress posts, #help/#resources/
// #partner forum posts+replies. Normal #chat does NOT count, /daily does
// NOT count. Consecutive IST days, unlimited. /streak, /streak leaderboard.
const ACTIVITY_CHANNELS = ['progress', 'help', 'resources', 'partner'];
export default {
  name: 'streak',
  commands: ['streak'],
  async onMessage(msg, ctx) {
    const parentId = msg.channel.parentId || msg.channel.id;
    const inProgress = parentId === ctx.channelId(msg.guild, 'progress');
    const counts = ACTIVITY_CHANNELS.some(k => parentId === ctx.channelId(msg.guild, k));
    if (!counts) return true;
    if (msg.webhookId || msg.system) return true;
    const isThread = msg.channel.id !== parentId;
    const threadOwner = msg.channel.ownerId;
    // Forum reply farming: replying in your own help/partner thread is not activity.
    // Creating the thread (first message, owner) counts; progress posts count.
    const ownThreadReply = isThread && threadOwner === msg.author.id &&
      msg.id !== msg.channel.id && !inProgress;
    if (ownThreadReply) return true;
    const hasAtt = (msg.attachments?.size || 0) > 0;
    if (!isMeaningful(msg.content, { minWords: inProgress ? 1 : 3, hasAttachment: hasAtt, allowAttachment: inProgress })) return true;
    const rec = ctx.user(msg.author.id);
    // Copy-paste / delete-repost same content on a later day does not count.
    const hash = contentHash(msg.content) || [...(msg.attachments?.values()||[])].map(a=>a.name+a.size).join(',');
    const today = istDateString(msg.createdAt);
    if (hash && rec.lastStreakHash === hash && rec.progressStreak?.lastDate !== today) return true;
    if (hash) rec.lastStreakHash = hash;
    const r = nextProgressStreak(rec, today);
    rec.progressStreak = { count: r.count, lastDate: r.lastDate, best: r.best };
    ctx.save();
    if (r.alreadyToday || !inProgress) return true; // reply only in #progress, once/day
    await msg.reply({ embeds: [ctx.embed(`Day ${r.count}`,
      r.reset
        ? `Your streak reset, and that is okay.\n\nStarting again from **Day 1** — post tomorrow to reach Day 2.\n\n» Best streak: **${r.best} days**`
        : r.count === 1
          ? `Your streak has started ${msg.author}\n\nPost your progress again tomorrow — that makes **Day 2**.\n\n» Best streak: **${r.best} days**`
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
      return interaction.reply({ embeds: [ctx.embed('streak leaderboard',
        lines.join('\n') || 'No streaks yet. Post in #progress, #help, #resources or #partner to start Day 1.')] });
    }
    const target = interaction.options.getUser?.('user') || interaction.user;
    const raw = ctx.user(target.id).progressStreak || { count: 0, best: 0, lastDate: null };
    const today = istDateString();
    const s = { ...raw, count: effectiveStreak(raw, today) };
    return interaction.reply({ embeds: [ctx.embed(`${target.username} · streak`,
      s.count
        ? `**Day ${s.count}** ${s.lastDate === today ? '(done for today ✅)' : '(be active today)'}\n\n» Best streak: **${s.best} days**\n\nBe active every day (#progress, #help, #resources, #partner) and the streak keeps growing — there is no limit.`
        : 'Your streak has not started yet.\n\nPost today\'s win in #progress — that makes **Day 1**.',
      { thumbnail: target.displayAvatarURL() })] });
  },
};
