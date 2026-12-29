import { profileData, HELPER_ROLE_KEYS } from '../lib/profile.js';
import { progressBar, pct, UI_BUTTONS, actionButton, rankLines } from '../lib/ui.js';
import { levelFromXp } from '../lib/xp.js';
import { effectiveStreak, effectiveBest } from '../lib/streak.js';
import { istDateString } from '../lib/social.js';
import { rankForLevel, nextRank } from '../lib/game.js';
import { streakCardPng } from '../lib/streakCard.js';

// /profile [user] — one clean card: level/XP/rank, streak, supporter,
// helper roles, looking-for-partner, bumps. Cache-first: the member comes
// from cache when present, data from the in-memory store only.
// Buttons (streak / leaderboard / partner / profile) are handled here:
// ephemeral replies, no mentions, global button cooldown in index.js.
async function renderProfile(interaction, ctx, target) {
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
  const name = member?.displayName || target.username;
  const span = d.intoLevel + d.neededForNext;
  const sup = d.supporter;
  const game = ctx.getDb().users[target.id]?.game || {};
  const rank = rankForLevel(d.level), nr = nextRank(d.level);
  const guildName = game.guild ? ctx.getDb().guilds?.[game.guild]?.name : null;
  const lines = [
    ctx.SEP, '',
    `**[Rank ${rank}] Level ${d.level}** · #${d.rank} of ${d.total}` +
      (nr ? ` · next rank ${nr[1]} at level ${nr[0]}` : ''), '',
    ...(game.card?.title ? [`*${game.card.title}*`, ''] : []),
    `${progressBar(d.intoLevel, span)} ${pct(d.intoLevel, span)}%`, '',
    `» **XP:** ${d.xp} total · ${d.neededForNext} XP to level ${d.level + 1}`, '',
    ctx.SEP, '',
    d.streak
      ? `🔥 **Streak:** Day ${d.streak} · best ${d.bestStreak} days`
      : `🔥 **Streak:** not started yet · best ${d.bestStreak} days`, '',
    sup.isSupporter
      ? '💛 **Supporter:** yes'
      : `💛 **Supporter:** help ${sup.help}/${sup.helpTarget} · resources ${sup.learn}/${sup.learnTarget} · bumps ${sup.bumps}/${sup.bumpTarget}`, '',
    `🛟 **Helper roles:** ${d.helpers.length ? d.helpers.map(h => `@${h}`).join(', ') : 'none yet'}`, '',
    `🤝 **Looking for partner:** ${d.lookingForPartner ? 'yes' : 'no'}`, '',
    `🚀 **Bumps:** ${d.bumps}`, '',
    `🪙 **Coins:** ${game.coins || 0} · ⚔️ **Quests done:** ${game.questsDone || 0}`, '',
    `🛡️ **Guild:** ${guildName || 'none — /guild create'}`, '',
    ...(game.card?.bio ? [`» ${game.card.bio}`, ''] : []),
    ctx.SEP,
  ];
  if (!d.hasData)
    lines.push('', 'No activity recorded yet — chat, post progress and help others to build this profile.');
  const partnerBtn = ctx.channelButtons
    ? ctx.channelButtons(guild, [['Find a partner', 'partner']]) : [];
  // Photo card auto-updates with streak/level; bought photo perk wins.
  let card = null;
  if (!game.card?.photo && d.streak > 0) {
    try { card = streakCardPng({ username: target.username, count: d.streak, best: d.bestStreak }); }
    catch { card = null; }
  }
  return {
    files: card ? [{ attachment: card, name: 'hunter-card.png' }] : [],
    embeds: [ctx.embed(`[${rank} Rank] ${name} · hunter card`, lines.join('\n'),
      { thumbnail: target.displayAvatarURL?.(),
        ...(game.card?.colour ? { color: game.card.colour } : {}),
        ...(game.card?.photo ? { image: game.card.photo }
          : card ? { image: 'attachment://hunter-card.png' } : {}) })],
    components: ctx.buttons ? ctx.buttons([
      actionButton(UI_BUTTONS.streak(target.id), 'Streak'),
      actionButton(UI_BUTTONS.leaderboard, 'Leaderboard'),
      ...partnerBtn,
    ]) : [],
  };
}
export default {
  name: 'profile',
  commands: ['profile'],
  async onCommand(interaction, ctx) {
    const target = interaction.options.getUser?.('user') || interaction.user;
    if (target.bot)
      return interaction.reply({ allowedMentions: { parse: [] }, ephemeral: true, embeds: [ctx.embed('profile',
        'Bots do not have a Desire profile. Try a member instead.',
        { thumbnail: target.displayAvatarURL?.() })] });
    const payload = await renderProfile(interaction, ctx, target);
    return interaction.reply({ allowedMentions: { parse: [] }, ...payload });
  },
  // ui:streak:<id> · ui:leaderboard · ui:profile:<id> — ephemeral, safe.
  async onButton(interaction, ctx) {
    const id = interaction.customId || '';
    if (id !== UI_BUTTONS.leaderboard &&
        !id.startsWith('ui:streak:') && !id.startsWith('ui:profile:')) return false;
    const db = ctx.getDb();
    const reply = (title, desc, extra = {}) => interaction.reply({
      allowedMentions: { parse: [] }, ephemeral: true,
      embeds: [ctx.embed(title, desc)], ...extra });
    if (id === UI_BUTTONS.leaderboard) {
      const sorted = Object.entries(db.users || {})
        .map(([uid, r]) => ({ uid, xp: r.xp || 0 })).sort((a, b) => b.xp - a.xp);
      const rows = await Promise.all(sorted.slice(0, 10).map(async (x) => {
        const u = ctx.client.users.cache.get(x.uid)
          || await ctx.client.users.fetch(x.uid).catch(() => null);
        return `${u ? u.username : 'member'} — lvl ${levelFromXp(x.xp)} · ${x.xp} XP`;
      }));
      const pos = sorted.findIndex(x => x.uid === interaction.user.id) + 1;
      await reply('leaderboard',
        `${ctx.SEP}\n\n${rows.length ? rankLines(rows) : 'No XP yet. Chat to start levelling up.'}\n\n${ctx.SEP}\n\n» your position: #${pos || sorted.length + 1}`);
      return true;
    }
    const targetId = id.split(':')[2];
    const target = ctx.client.users.cache.get(targetId)
      || await ctx.client.users.fetch(targetId).catch(() => null)
      || interaction.user;
    if (id.startsWith('ui:profile:')) {
      const payload = await renderProfile(interaction, ctx, target);
      await interaction.reply({ allowedMentions: { parse: [] }, ephemeral: true, ...payload });
      return true;
    }
    const raw = db.users?.[target.id]?.progressStreak || { count: 0, best: 0, lastDate: null };
    const today = istDateString();
    const count = effectiveStreak(raw, today);
    const best = effectiveBest(raw, today);
    await reply(`${target.username} · streak`,
      count
        ? `${ctx.SEP}\n\n**Day ${count}** ${raw.lastDate === today ? '(done for today)' : '(post a photo in #progress today)'}\n\n» Best streak: **${best} days**\n\n${ctx.SEP}`
        : `${ctx.SEP}\n\nYour streak has not started yet.\n\nPost today's progress photo in #progress — that makes **Day 1**.\n\n${ctx.SEP}`,
      { components: ctx.buttons ? ctx.buttons([
          actionButton(UI_BUTTONS.profile(target.id), 'Profile'),
          actionButton(UI_BUTTONS.leaderboard, 'Leaderboard'),
          ...(ctx.channelButtons ? ctx.channelButtons(interaction.guild, [['Post progress', 'progress']]) : []),
        ]) : [] });
    return true;
  },
};
