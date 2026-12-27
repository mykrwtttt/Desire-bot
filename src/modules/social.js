import { istDateString, nextStreak, buddySet, buddyRemove } from '../lib/social.js';

// /ping, /daily (IST streak +25 XP), /buddy set|show|remove (mutual accept).
export default {
  name: 'social',
  commands: ['ping', 'daily', 'buddy'],
  async onCommand(interaction, ctx) {
    const { client, getDb, user, save, embed, SEP } = ctx;
    const db = getDb(), rec = user(interaction.user.id);
    if (interaction.commandName === 'ping')
      return interaction.reply({ ephemeral: true, content: `pong · ${client.ws.ping}ms` });
    if (interaction.commandName === 'daily') {
      const today = istDateString();
      const r = nextStreak(rec.lastDaily, today, rec.streak);
      if (r.alreadyClaimed)
        return interaction.reply({ ephemeral: true, content: `aaj ka ho gaya · streak ${r.streak} din` });
      rec.streak = r.streak; rec.lastDaily = today; rec.xp += ctx.config.dailyXp; save();
      return interaction.reply({ embeds: [embed('daily',
        `${SEP}\n» streak ${r.streak} din\n» +${ctx.config.dailyXp} XP · keep going`)] });
    }
    // buddy
    const sub = interaction.options.getSubcommand();
    if (sub === 'set') {
      const target = interaction.options.getUser('user');
      if (target.bot) return interaction.reply({ ephemeral: true, content: 'bot buddy ni ban sakta' });
      const r = buddySet(db.buddy, interaction.user.id, target.id); save();
      if (!r.ok) return interaction.reply({ ephemeral: true, content:
        r.reason === 'self' ? 'khud ke buddy ni ban sakte' : `already paired with <@${r.buddy}>` });
      return interaction.reply(r.paired
        ? `buddy paired: ${interaction.user} + ${target} · ek dusre ko mention karke bulana jab koi gayab ho`
        : { ephemeral: true, content: `${target} ko bol diya. wo \`/buddy set\` tumpe karega to pair ban jayega` });
    }
    if (sub === 'show') {
      const b = db.buddy.pairs[interaction.user.id];
      return interaction.reply({ ephemeral: true, content: b ? `tumhara buddy: <@${b}>` : 'abhi koi buddy ni hai' });
    }
    const r = buddyRemove(db.buddy, interaction.user.id); save();
    return interaction.reply({ ephemeral: true, content: r.removed ? 'buddy pairing hata di' : 'koi pairing thi hi ni' });
  },
};
