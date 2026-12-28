import { istDateString, nextStreak, buddySet, buddyRemove } from '../lib/social.js';

// /ping, /daily (IST streak +25 XP), /buddy set|show|remove (mutual accept).
export default {
  name: 'social',
  commands: ['ping', 'daily', 'buddy'],
  async onCommand(interaction, ctx) {
    const { client, getDb, user, save, embed, SEP } = ctx;
    const db = getDb(), rec = user(interaction.user.id);
    if (interaction.commandName === 'ping')
      return interaction.reply({ ephemeral: true, embeds: [embed('🏓 pong', `» Latency: **${client.ws.ping}ms**`)] });
    if (interaction.commandName === 'daily') {
      const today = istDateString();
      const r = nextStreak(rec.lastDaily, today, rec.streak);
      if (r.alreadyClaimed)
        return interaction.reply({ ephemeral: true, embeds: [embed('🤍 daily', `Today's check-in is already done.\n\n» Streak: **${r.streak} days** 🔥`)] });
      rec.streak = r.streak; rec.lastDaily = today; rec.xp += ctx.config.dailyXp; save();
      return interaction.reply({ embeds: [embed('🤍 daily check-in',
        `Streak: **${r.streak} days** 🔥\n\n» +${ctx.config.dailyXp} XP earned\n\n${SEP}\n\nKeep going. Come back tomorrow. 🤍`)] });
    }
    // buddy
    const sub = interaction.options.getSubcommand();
    if (sub === 'set') {
      const target = interaction.options.getUser('user');
      if (target.bot) return interaction.reply({ ephemeral: true, embeds: [embed('🤝 buddy', 'A bot cannot be your buddy. Pick a human. 🤍')] });
      const r = buddySet(db.buddy, interaction.user.id, target.id); save();
      if (!r.ok) return interaction.reply({ ephemeral: true, embeds: [embed('🤝 buddy',
        r.reason === 'self' ? 'You cannot be your own buddy.' : `You are already buddies with <@${r.buddy}>.`)] });
      return interaction.reply(r.paired
        ? { embeds: [embed('🤝 buddy paired', `${interaction.user} + ${target} 🤍\n\nMention each other when one of you goes quiet. Grow together.`)] }
        : { ephemeral: true, embeds: [embed('🤝 buddy request', `${target} has been asked.\n\nWhen they run \`/buddy set\` on you, you will be paired.`)] });
    }
    if (sub === 'show') {
      const b = db.buddy.pairs[interaction.user.id];
      return interaction.reply({ ephemeral: true, embeds: [embed('🤝 buddy', b ? `Your buddy: <@${b}> 🤍` : 'No buddy yet. Find one in #partner or use `/buddy set`.')] });
    }
    const r = buddyRemove(db.buddy, interaction.user.id); save();
    return interaction.reply({ ephemeral: true, embeds: [embed('🤝 buddy', r.removed ? 'Buddy pairing removed.' : 'There was no pairing to remove.')] });
  },
};
