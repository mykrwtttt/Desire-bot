import { nextProgressStreak, streakFlame, effectiveStreak, effectiveBest, STREAK_EPOCH, streakNoticeKind, markStreakNotice, STREAK_NOTE_DELETE_MS, hasProgressPhoto, isProgressPhoto } from '../lib/streak.js';
import { istDateString, graceDateFor, prevDayStr } from '../lib/social.js';
import { emptyState, PANEL_COLORS } from '../lib/ui.js';
import { UI_BUTTONS, actionButton, rankLines } from '../lib/ui.js';
import { streakFrameCardPng } from '../lib/playerCard.js';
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
        if (note) setTimeout(() => note.delete().catch(() => {}), STREAK_NOTE_DELETE_MS).unref?.();
      }
      return true;
    }
    // Re-posting the same photo on a later day does not count.
    const hash = [...(msg.attachments?.values() || [])]
      .filter(isProgressPhoto).map(a => `${a.name}:${a.size}`).join(',');
    if (hash && rec.lastStreakHash === hash && rec.progressStreak?.lastDate !== today) return true;
    if (hash) rec.lastStreakHash = hash;
    // Midnight grace (audit 96): a photo in the first 2 hours
    // after IST midnight counts for yesterday when yesterday is
    // the missing day, so a late finish keeps the streak. When
    // yesterday already counted, it counts for today as usual.
    const graceDate = graceDateFor(msg.createdAt);
    const countDate = graceDate &&
        rec.progressStreak?.lastDate === prevDayStr(graceDate)
      ? graceDate : today;
    const r = nextProgressStreak(rec, countDate);
    rec.progressStreak = { count: r.count, lastDate: r.lastDate, best: r.best };
    ctx.save();
    // Confirmation only in the progress channel, once per day per
    // member (first counted photo); the card auto-deletes after
    // 30 minutes so the channel stays clean (da, 2026-12-31).
    const kind = streakNoticeKind(rec, countDate, inProgress);
    if (!kind) return true;
    // Streak panel inside its embed, nothing above it (da).
    const sent = await msg.reply({ allowedMentions: { parse: [], users: [msg.author.id], repliedUser: false },
      embeds: [ctx.embed('', '', { author: false,
        image: 'attachment://streak-card.png',
        color: PANEL_COLORS.streak })],
      files: [{ attachment: streakFrameCardPng({ username: msg.author.username,
        count: r.count, best: r.best, doneToday: countDate === today }),
        name: 'streak-card.png' }] }).catch(() => null);
    if (sent) {
      markStreakNotice(rec, countDate, kind); ctx.save();
      setTimeout(() => sent.delete().catch(() => {}), STREAK_NOTE_DELETE_MS).unref?.();
    }
    return true;
  },
  async onCommand(interaction, ctx) {
    // Defer first (audit 101): leaderboard user fetches and
    // card renders must not eat the 3-second reply window.
    let deferred = false;
    if (interaction.deferReply) {
      deferred = true;
      await interaction.deferReply().catch(() => {});
    }
    const respond = (payload) => deferred
      ? interaction.editReply(payload) : interaction.reply(payload);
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
      return respond({ allowedMentions: { parse: [] },
        embeds: [ctx.embed('streak leaderboard',
          rows.length ? `${ctx.SEP}\n\n${rankLines(rows)}\n\n${ctx.SEP}`
            : emptyState('No streaks yet.',
                `post a photo in ${ctx.chanMention(interaction.guild, 'progress')} to start Day 1.`))],
        components: ctx.buttons ? ctx.buttons([
          actionButton(UI_BUTTONS.streak(interaction.user.id), 'My streak'),
          ...(ctx.channelButtons ? ctx.channelButtons(interaction.guild, [['Post progress', 'progress']]) : [])]) : [] });
    }
    const target = interaction.options.getUser?.('user') || interaction.user;
    const raw = db.users[target.id]?.progressStreak || { count: 0, best: 0, lastDate: null }; // read-only: no record for lookups
    const today = istDateString();
    const s = { ...raw, count: effectiveStreak(raw, today), best: effectiveBest(raw, today) };
    // Streak panel in its embed (da); render failure falls
    // back to the same words as a plain embed, never both.
    let card = null;
    try { card = streakFrameCardPng({ username: target.username,
      count: s.count, best: s.best, doneToday: s.lastDate === today }); }
    catch { card = null; }
    return respond({ allowedMentions: { parse: [] },
      ...(card
        ? { embeds: [ctx.embed('', '', { author: false,
              image: 'attachment://streak-card.png',
              color: PANEL_COLORS.streak })],
            files: [{ attachment: card, name: 'streak-card.png' }] }
        : { embeds: [ctx.embed(`${target.username} · streak`,
            s.count
              ? `**Day ${s.count}** ${s.lastDate === today ? '(done for today)' : `(post a photo in ${ctx.chanMention(interaction.guild, 'progress')} today)`}\n\n» Best streak: **${s.best} days**`
              : emptyState('Your streak has not started yet.',
                  `post today's progress photo in ${ctx.chanMention(interaction.guild, 'progress')} — that makes **Day 1**.`))] }),
      components: ctx.buttons ? ctx.buttons([
        actionButton(UI_BUTTONS.profile(target.id), 'Profile'),
        ...(ctx.channelButtons ? ctx.channelButtons(interaction.guild, [['Post progress', 'progress']]) : [])]) : [] });
  },
};
