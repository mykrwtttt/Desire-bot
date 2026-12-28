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
        return interaction.reply({ ephemeral: true, embeds: [embed('🤍 daily', `Aaj ka check-in ho gaya hai.\n\n» Streak: **${r.streak} din** 🔥`)] });
      rec.streak = r.streak; rec.lastDaily = today; rec.xp += ctx.config.dailyXp; save();
      return interaction.reply({ embeds: [embed('🤍 daily check-in',
        `Streak: **${r.streak} din** 🔥\n\n» +${ctx.config.dailyXp} XP mila\n\n${SEP}\n\nKeep going. Kal phir aana. 🤍`)] });
    }
    // buddy
    const sub = interaction.options.getSubcommand();
    if (sub === 'set') {
      const target = interaction.options.getUser('user');
      if (target.bot) return interaction.reply({ ephemeral: true, embeds: [embed('🤝 buddy', 'Bot buddy ni ban sakta. Kisi insaan ko chuno. 🤍')] });
      const r = buddySet(db.buddy, interaction.user.id, target.id); save();
      if (!r.ok) return interaction.reply({ ephemeral: true, embeds: [embed('🤝 buddy',
        r.reason === 'self' ? 'Khud ke buddy ni ban sakte.' : `Tum already <@${r.buddy}> ke buddy ho.`)] });
      return interaction.reply(r.paired
        ? { embeds: [embed('🤝 buddy paired', `${interaction.user} + ${target} 🤍\n\nEk dusre ko mention karke bulana jab koi gayab ho. Grow together.`)] }
        : { ephemeral: true, embeds: [embed('🤝 buddy request', `${target} ko bol diya hai.\n\nWo \`/buddy set\` tumpe karega to pair ban jayega.`)] });
    }
    if (sub === 'show') {
      const b = db.buddy.pairs[interaction.user.id];
      return interaction.reply({ ephemeral: true, embeds: [embed('🤝 buddy', b ? `Tumhara buddy: <@${b}> 🤍` : 'Abhi koi buddy ni hai. #partner me dhundho ya `/buddy set` karo.')] });
    }
    const r = buddyRemove(db.buddy, interaction.user.id); save();
    return interaction.reply({ ephemeral: true, embeds: [embed('🤝 buddy', r.removed ? 'Buddy pairing hata di.' : 'Koi pairing thi hi ni.')] });
  },
};
