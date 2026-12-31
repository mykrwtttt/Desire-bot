import { fetchAvatar } from '../lib/shared.js';
import { profileData, HELPER_ROLE_KEYS } from '../lib/profile.js';
import { UI_BUTTONS, actionButton, PANEL_COLORS } from '../lib/ui.js';
import { levelProgress } from '../lib/xp.js';
import { effectiveStreak, effectiveBest } from '../lib/streak.js';
import { istDateString } from '../lib/social.js';
import { rankForLevel, rankLabel, activeGoals } from '../lib/game.js';
import { withRenderSlot } from '../lib/renderQueue.js';
import { hunterCardPng, streakFrameCardPng } from '../lib/playerCard.js';
import { leaderboardPayload } from '../lib/systemPages.js';
import { cardPayload } from '../lib/cardReply.js';

// /profile [user] — plain hunter card only (rank/level/XP/streak,
// locked goals, quests done). No edit/shop/perks (removed
// 2026-12-31, da). Profile/leaderboard/streak buttons are handled
// here too: ephemeral replies, no mentions.
async function renderProfile(interaction, ctx, target) {
  return withRenderSlot(() => renderProfileInner(interaction, ctx, target));
}
async function renderProfileInner(interaction, ctx, target) {
  const guild = interaction.guild;
  const member = guild?.members.cache.get(target.id)
    || await guild?.members.fetch(target.id).catch(() => null);
  const heldRole = (key) => {
    const r = ctx.roleOf(guild, key);
    return !!(r && member?.roles.cache.has(r.id));
  };
  const d = profileData(ctx.getDb(), target.id, {
    today: istDateString(),
    target: { helpMessages: ctx.config.supporterHelpTarget, learnPosts: ctx.config.supporterLearnTarget },
    held: {
      supporter: heldRole('supporter'),
      lookingPartner: heldRole('looking-partner'),
      helpers: HELPER_ROLE_KEYS.filter(k => heldRole(k)),
    },
  });
  const rec = ctx.getDb().users[target.id] || {};
  const game = rec.game || {};
  const avatar = await fetchAvatar(target);
  const prog = levelProgress(d.xp);
  const goals = activeGoals(rec);
  const notStarted = !d.xp && !d.streak && !(game.questsDone > 0) &&
    !goals.length;
  const png = hunterCardPng({ username: target.username, level: d.level,
    rank: rankLabel(rankForLevel(d.level)), streak: d.streak,
    xp: prog.intoLevel, xpNext: prog.intoLevel + prog.neededForNext,
    avatar, goals, questsDone: game.questsDone || 0, notStarted });
  // Photo card only: the hunter card already carries
  // name/rank/level/streak/XP/goals/quests done.
  return { files: [{ attachment: png, name: 'hunter-card.png' }],
    embeds: [] };
}

export default {
  name: 'profile',
  commands: ['profile'],
  async onCommand(interaction, ctx) {
    const target = interaction.options.getUser?.('user') || interaction.user;
    if (target.bot)
      return interaction.reply(cardPayload(ctx, { flags: 64, title: 'profile',
        desc: 'Bots do not have a Desire profile. Try a member instead.' }));
    // Defer first: avatar fetch + card render must not eat the
    // 3-second reply window and look like a failed command.
    await interaction.deferReply?.();
    const payload = await renderProfile(interaction, ctx, target);
    return interaction.deferred || interaction.editReply
      ? interaction.editReply({ allowedMentions: { parse: [] }, ...payload })
      : interaction.reply({ allowedMentions: { parse: [] }, ...payload });
  },
  async onButton(interaction, ctx) {
    const id = interaction.customId || '';
    // Stale edit/shop buttons from old cards: answer, change nothing.
    if (/^profile:(edit|shop):/.test(id)) {
      await interaction.reply(cardPayload(ctx, { flags: 64,
        title: 'profile',
        desc: 'This is an old card and profile editing is gone. Run `/profile` for your hunter card.' }));
      return true;
    }
    if (id !== UI_BUTTONS.leaderboard &&
        !id.startsWith('ui:streak:') && !id.startsWith('ui:profile:'))
      return false;
    const db = ctx.getDb();
    if (id === UI_BUTTONS.leaderboard) {
      await interaction.deferReply?.({ flags: 64 }).catch(() => {});
      const payload = await leaderboardPayload(ctx, db, interaction.user.id, 0);
      await (interaction.deferred ? interaction.editReply(payload)
        : interaction.reply({ flags: 64, ...payload }));
      return true;
    }
    const targetId = id.split(':')[2];
    const target = ctx.client.users.cache.get(targetId)
      || await ctx.client.users.fetch(targetId).catch(() => null)
      || interaction.user;
    if (id.startsWith('ui:profile:')) {
      await interaction.deferReply?.({ flags: 64 }).catch(() => {});
      const payload = await renderProfile(interaction, ctx, target);
      await (interaction.deferred
        ? interaction.editReply({ allowedMentions: { parse: [] }, ...payload })
        : interaction.reply({ allowedMentions: { parse: [] }, flags: 64, ...payload }));
      return true;
    }
    const raw = db.users?.[target.id]?.progressStreak || { count: 0, best: 0, lastDate: null };
    const today = istDateString();
    const count = effectiveStreak(raw, today);
    const best = effectiveBest(raw, today);
    await interaction.reply({
      allowedMentions: { parse: [] }, flags: 64,
      files: [{ attachment: streakFrameCardPng({
        username: target.username, count, best,
        doneToday: raw.lastDate === today }), name: 'streak-card.png' }],
      embeds: [ctx.embed('', '', { author: false,
        image: 'attachment://streak-card.png',
        color: PANEL_COLORS.streak })],
      components: ctx.buttons ? ctx.buttons([
          actionButton(UI_BUTTONS.profile(target.id), 'Profile'),
          actionButton(UI_BUTTONS.leaderboard, 'Leaderboard'),
          ...(ctx.channelButtons ? ctx.channelButtons(interaction.guild, [['Post progress', 'progress']]) : []),
        ]) : [] });
    return true;
  },
};
