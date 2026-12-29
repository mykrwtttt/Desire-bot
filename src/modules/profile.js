import { profileData, HELPER_ROLE_KEYS } from '../lib/profile.js';
import { progressBar, pct, UI_BUTTONS, actionButton, rankLines } from '../lib/ui.js';
import { levelFromXp, levelProgress } from '../lib/xp.js';
import { effectiveStreak, effectiveBest } from '../lib/streak.js';
import { istDateString } from '../lib/social.js';
import { rankForLevel, nextRank } from '../lib/game.js';
import { hunterCardPng } from '../lib/playerCard.js';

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
  const game = ctx.getDb().users[target.id]?.game || {};
  // Photo only (da): hunter card image, no text/embed beside it.
  // Name, level, rank, streak, XP change inside the photo per player.
  let avatar = null;
  try {
    const url = target.displayAvatarURL({ extension: 'png', size: 256 });
    const res = await fetch(url);
    if (res.ok) avatar = Buffer.from(await res.arrayBuffer());
  } catch { /* silhouette stays */ }
  const prog = levelProgress(d.xp);
  const card = hunterCardPng({ username: target.username, level: d.level,
    rank: rankForLevel(d.level), streak: d.streak, xp: prog.intoLevel,
    xpNext: prog.intoLevel + prog.neededForNext,
    coins: game.coins || 0, avatar,
    guild: game.guild ? ctx.getDb().guilds?.[game.guild]?.name || '' : '' });
  return { files: [{ attachment: card, name: 'hunter-card.png' }] };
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
