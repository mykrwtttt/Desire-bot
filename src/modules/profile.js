import { profileData, HELPER_ROLE_KEYS } from '../lib/profile.js';
import { progressBar, pct } from '../lib/ui.js';
import { istDateString } from '../lib/social.js';

// /profile [user] — one clean card: level/XP/rank, streak, supporter,
// helper roles, looking-for-partner, bumps. Cache-first: the member comes
// from cache when present, data from the in-memory store only.
export default {
  name: 'profile',
  commands: ['profile'],
  async onCommand(interaction, ctx) {
    const target = interaction.options.getUser?.('user') || interaction.user;
    if (target.bot)
      return interaction.reply({ allowedMentions: { parse: [] }, ephemeral: true, embeds: [ctx.embed('profile',
        'Bots do not have a Desire profile. Try a member instead.',
        { thumbnail: target.displayAvatarURL?.() })] });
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
    const lines = [
      `⭐ **Level ${d.level}** · rank #${d.rank} of ${d.total}`,
      `${progressBar(d.intoLevel, span)} ${pct(d.intoLevel, span)}%`,
      `» **XP:** ${d.xp} total · ${d.neededForNext} XP to level ${d.level + 1}`,
      '',
      ctx.SEP,
      '',
      d.streak
        ? `🔥 **Streak:** Day ${d.streak} · best ${d.bestStreak} days`
        : `🔥 **Streak:** not started yet · best ${d.bestStreak} days`,
      '',
      sup.isSupporter
        ? '💛 **Supporter:** yes'
        : `💛 **Supporter:** help ${sup.help}/${sup.helpTarget} · resources ${sup.learn}/${sup.learnTarget} · bumps ${sup.bumps}/${sup.bumpTarget}`,
      '',
      `🛟 **Helper roles:** ${d.helpers.length ? d.helpers.map(h => `@${h}`).join(', ') : 'none yet'}`,
      '',
      `🤝 **Looking for partner:** ${d.lookingForPartner ? 'yes' : 'no'}`,
      '',
      `🚀 **Bumps:** ${d.bumps}`,
    ];
    if (!d.hasData)
      lines.push('', 'No activity recorded yet — chat, post progress and help others to build this profile.');
    return interaction.reply({ allowedMentions: { parse: [] }, embeds: [ctx.embed(`${name} · profile`,
      lines.join('\n'), { thumbnail: target.displayAvatarURL?.() })] });
  },
};
