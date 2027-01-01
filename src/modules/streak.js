import { Events } from 'discord.js';
import { nextProgressStreak, effectiveStreak, effectiveBest, STREAK_EPOCH, STREAK_RESCUE_DM_HOUR_IST, streakRescueDm, streakNoticeKind, markStreakNotice, STREAK_NOTE_DELETE_MS, hasProgressPhoto, isProgressPhoto } from '../lib/streak.js';
import { logger } from '../lib/logger.js';
import { STREAK_RESCUE_1_B64, STREAK_RESCUE_2_B64,
  STREAK_RESCUE_3_B64 } from '../lib/cardAssetsPanels4.js';
const RESCUE_BANNERS = [STREAK_RESCUE_1_B64, STREAK_RESCUE_2_B64,
  STREAK_RESCUE_3_B64];

// Streak-rescue DMs (da, 2027-01-01): TEST MODE for now — the
// three messages go to da's DM once so he can feel them, even
// though his streak is fine. Member DMs stay OFF until da
// says ok; then this flag flips and the test sender is
// removed in the same push (da pre-approved, no re-asking).
const RESCUE_DM_LIVE = false;
const istHour = () => Number(new Intl.DateTimeFormat('en-GB',
  { timeZone: 'Asia/Kolkata', hour: '2-digit', hour12: false }).format(new Date()));
// Banner carries the title, embed carries the words — never
// the same text twice (da's one-format rule).
const dmPayload = (ctx, dm) => ({ allowedMentions: { parse: [] },
  embeds: [ctx.embed('', `${ctx.SEP}\n\n${dm.desc}\n\n${ctx.SEP}`,
    { image: 'attachment://streak-rescue.png' })],
  files: [{ attachment: Buffer.from(RESCUE_BANNERS[dm.stage - 1], 'base64'),
    name: 'streak-rescue.png' }] });
import { istDateString, graceDateFor, prevDayStr } from '../lib/social.js';
import { emptyState } from '../lib/ui.js';
import { UI_BUTTONS, actionButton } from '../lib/ui.js';
import { streakFrameCardPng } from '../lib/playerCard.js';
import { cardPayload } from '../lib/cardReply.js';
import { streakLeaderboardPayload } from '../lib/systemPages.js';

// Progress streak: ONLY #progress PHOTOS count (da order) — text-only
// messages in #progress do not count, and #help, #partner, #resources,
// #advice, #promotion and #chat never count. Consecutive IST days.
export default {
  name: 'streak',
  commands: ['streak'],
  register(ctx) {
    const sendTestDms = async () => {
      try {
        const db = ctx.getDb();
        if (db.streakRescueTestSentV2) return;
        const guild = ctx.client.guilds.cache.get(ctx.config.guildId);
        if (!guild) return;
        const ownerId = ctx.config.ownerId || guild.ownerId;
        const owner = await guild.members.fetch(ownerId).catch(() => null)
          || await ctx.client.users.fetch(ownerId).catch(() => null);
        if (!owner) return;
        const today = istDateString();
        const shift = (n) => new Date(Date.parse(today) + n * 86_400_000)
          .toISOString().slice(0, 10);
        const mention = ctx.chanMention(guild, 'progress');
        const samples = [1, 4, 7].map((diff) => streakRescueDm(
          { progressStreak: { count: 4, best: 9, lastDate: shift(-diff) } },
          today, mention));
        for (const dm of samples) await owner.send(dmPayload(ctx, dm));
        db.streakRescueTestSentV2 = today; ctx.save();
      } catch (e) { logger.error('streak-rescue-test', e.message); }
    };
    const tick = async () => {
      try {
        if (!RESCUE_DM_LIVE || istHour() < STREAK_RESCUE_DM_HOUR_IST) return;
        const guild = ctx.client.guilds.cache.get(ctx.config.guildId);
        if (!guild || !ctx.isEnabled('streak')) return;
        const today = istDateString();
        const db = ctx.getDb();
        const mention = ctx.chanMention(guild, 'progress');
        for (const [id, rec] of Object.entries(db.users || {})) {
          const dm = streakRescueDm(rec, today, mention);
          if (!dm) continue;
          const sent = rec.streakRescueDm?.lastDate === rec.progressStreak.lastDate
            ? rec.streakRescueDm.stages : [];
          if (sent.includes(dm.stage)) continue;
          const member = guild.members.cache.get(id)
            || await guild.members.fetch(id).catch(() => null);
          if (!member || member.user.bot) continue;
          // Mark before sending: a closed DM must not retry
          // every tick and turn into spam.
          rec.streakRescueDm = { lastDate: rec.progressStreak.lastDate,
            stages: [...sent, dm.stage] };
          ctx.save();
          await member.send(dmPayload(ctx, dm)).catch(() => {});
        }
      } catch (e) { logger.error('streak-rescue-dm', e.message); }
    };
    ctx.client.once(Events.ClientReady, () => {
      sendTestDms(); // instantly on ready (da), no delay
      setTimeout(tick, 30_000).unref?.();
      setInterval(tick, 600e3).unref?.();
    });
  },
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
    delete rec.streakRescueDm; // saved — rescue nudges start fresh next time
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
        })],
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
      // Saitama panel image, top 5 (da final 2027-01-01) —
      // same shape as /leaderboard, no pagination buttons.
      return respond(await streakLeaderboardPayload(
        ctx, db, interaction.user.id));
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
              })],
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
