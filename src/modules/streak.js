import { nextProgressStreak, streakFlame, effectiveStreak, effectiveBest, STREAK_EPOCH, streakNoticeKind, markStreakNotice, streakNoticeText, hasProgressPhoto, isProgressPhoto } from '../lib/streak.js';
import { istDateString } from '../lib/social.js';
import { UI_BUTTONS, actionButton, rankLines } from '../lib/ui.js';
import { streakFrameCardPng, infoCardPng } from '../lib/playerCard.js';
import { cardPayload } from '../lib/cardReply.js';

// Progress streak: ONLY #progress PHOTOS count (da order) — text-only
// messages in #progress do not count, and #help, #partner, #resources,
// #advice, #promotion and #chat never count. Consecutive IST days.
export default {
  name: 'streak',
  commands: ['streak'],
  async onMessage(msg, ctx) {
    const progressId = ctx.channelId(msg.guild, 'progress');
    const inProgress = msg.channel.id === progressId || msg.channel.parentId === progressId;
    if (!inProgress) return true;
    if (msg.webhookId || msg.system) return true;
    const today = istDateString(msg.createdAt);
    if (today < STREAK_EPOCH) return true; // feature did not exist yet
    const rec = ctx.user(msg.author.id);
    if (!hasProgressPhoto(msg)) {
      // Text/video/file in #progress: no streak. One gentle notice per
      // day (only if today is not already counted), then silence.
      if ((msg.content || '').trim() &&
          rec.progressStreak?.lastDate !== today &&
          rec.streakPhotoNoticeDate !== today) {
        rec.streakPhotoNoticeDate = today; ctx.save();
        const note = await msg.reply(cardPayload(ctx, { title: 'streak',
          desc: `${ctx.SEP}\n\n» Only a photo counts for the streak. Post a progress photo today to count Day ${(rec.progressStreak?.count || 0) + 1}.\n\n${ctx.SEP}` }))
          .catch(() => null);
        if (note) setTimeout(() => note.delete().catch(() => {}), 15_000);
      }
      return true;
    }
    // Re-posting the same photo on a later day does not count.
    const hash = [...(msg.attachments?.values() || [])]
      .filter(isProgressPhoto).map(a => `${a.name}:${a.size}`).join(',');
    if (hash && rec.lastStreakHash === hash && rec.progressStreak?.lastDate !== today) return true;
    if (hash) rec.lastStreakHash = hash;
    const r = nextProgressStreak(rec, today);
    rec.progressStreak = { count: r.count, lastDate: r.lastDate, best: r.best };
    ctx.save();
    // Confirmation only in #progress: first progress post of the day shows
    // the streak started, one repeat shows already-counted, then silence.
    const kind = streakNoticeKind(rec, today, inProgress);
    if (!kind) return true;
    const sent = await msg.reply({ allowedMentions: { parse: [], users: [msg.author.id], repliedUser: false },
      files: [{ attachment: streakFrameCardPng({ username: msg.author.username,
        count: r.count, best: r.best, doneToday: true }),
        name: 'streak-card.png' }],
      embeds: [ctx.embed(`Day ${r.count}`,
        streakNoticeText(kind, r, msg.author),
        { thumbnail: msg.author.displayAvatarURL(),
          image: 'attachment://streak-card.png' })] }).then(() => true).catch(() => false);
    if (sent) { markStreakNotice(rec, today, kind); ctx.save(); }
    return true;
  },
  async onCommand(interaction, ctx) {
    const sub = interaction.options.getSubcommand?.() || 'show';
    const db = ctx.getDb();
    if (sub === 'leaderboard') {
      const sorted = Object.entries(db.users)
        .map(([uid, r]) => ({ uid, s: r.progressStreak || { count: 0, best: 0 } }))
        .map(x => ({ ...x, eff: effectiveStreak(x.s, istDateString()) })).filter(x => x.eff > 0).sort((a, b) => b.eff - a.eff || (b.s.best||0)-(a.s.best||0)).slice(0, 10);
      const rows = await Promise.all(sorted.map(async (x) => {
        const u = ctx.client.users.cache.get(x.uid) || await ctx.client.users.fetch(x.uid).catch(() => null);
        return `${u ? u.username : 'member'} — ${streakFlame(x.eff)} Day ${x.eff} · best ${effectiveBest(x.s, istDateString())}`;
      }));
      return interaction.reply({ allowedMentions: { parse: [] },
        files: [{ attachment: infoCardPng({ title: 'streak leaderboard',
          lines: rows.length ? rows.map((r, i) => `${i + 1}. ${r}`)
            : ['No streaks yet.', 'Post a photo in progress to start Day 1.'],
          footer: 'Post a progress photo every day' }),
          name: 'streak-leaderboard.png' }],
        embeds: [ctx.embed('streak leaderboard',
          `${ctx.SEP}\n\n${rows.length ? rankLines(rows) : 'No streaks yet. Post a photo in #progress to start Day 1.'}\n\n${ctx.SEP}`,
          { image: 'attachment://streak-leaderboard.png' })],
        components: ctx.buttons ? ctx.buttons([
          actionButton(UI_BUTTONS.streak(interaction.user.id), 'My streak'),
          ...(ctx.channelButtons ? ctx.channelButtons(interaction.guild, [['Post progress', 'progress']]) : [])]) : [] });
    }
    const target = interaction.options.getUser?.('user') || interaction.user;
    const raw = db.users[target.id]?.progressStreak || { count: 0, best: 0, lastDate: null }; // read-only: no record for lookups
    const today = istDateString();
    const s = { ...raw, count: effectiveStreak(raw, today), best: effectiveBest(raw, today) };
    // Shareable card image (pure-JS PNG, no extra dependency). If
    // rendering ever fails, the embed alone still goes out.
    let card = null;
    try { card = streakFrameCardPng({ username: target.username,
      count: s.count, best: s.best, doneToday: s.lastDate === today }); }
    catch { card = null; }
    return interaction.reply({ allowedMentions: { parse: [] },
      files: card ? [{ attachment: card, name: 'streak-card.png' }] : [],
      embeds: [ctx.embed(`${target.username} · streak`,
        s.count
          ? `${ctx.SEP}\n\n**Day ${s.count}** ${s.lastDate === today ? '(done for today)' : '(post a photo in #progress today)'}\n\n» Best streak: **${s.best} days**\n\nPost a photo in #progress every day and the streak keeps growing — there is no limit.\n\n${ctx.SEP}`
          : `${ctx.SEP}\n\nYour streak has not started yet.\n\nPost today's progress photo in #progress — that makes **Day 1**.\n\n${ctx.SEP}`,
        { thumbnail: target.displayAvatarURL(),
          ...(card ? { image: 'attachment://streak-card.png' } : {}) })],
      components: ctx.buttons ? ctx.buttons([
        actionButton(UI_BUTTONS.profile(target.id), 'Profile'),
        ...(ctx.channelButtons ? ctx.channelButtons(interaction.guild, [['Post progress', 'progress']]) : [])]) : [] });
  },
};
