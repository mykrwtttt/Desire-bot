import { istDateString, buddySet, buddyRemove } from '../lib/social.js';
import { dailyForDate } from '../lib/daily.js';

// /ping, /daily (quote+task view only, NO streak claim), /buddy.
export default {
  name: 'social',
  commands: ['ping', 'daily', 'buddy'],
  async onCommand(interaction, ctx) {
    const { client, getDb, user, save, embed, SEP } = ctx;
    const db = getDb(), rec = user(interaction.user.id);
    if (interaction.commandName === 'ping')
      return interaction.reply({ ephemeral: true, embeds: [embed('pong', `» Latency: **${client.ws.ping}ms**`)] });
    if (interaction.commandName === 'daily') {
      const { quote, task } = dailyForDate(istDateString());
      return interaction.reply({ embeds: [embed('daily',
        `**${quote}**\n\n🎯 **Today's task** — ${task}\n\n${SEP}\n\nStreak comes from real activity: post in #progress, #help, #resources or #partner.`)] });
    }
    // buddy
    const sub = interaction.options.getSubcommand();
    if (sub === 'set') {
      const target = interaction.options.getUser('user');
      if (target.bot) return interaction.reply({ ephemeral: true, embeds: [embed('buddy', 'A bot cannot be your buddy. Pick a human.')] });
      const r = buddySet(db.buddy, interaction.user.id, target.id); save();
      if (!r.ok) return interaction.reply({ ephemeral: true, embeds: [embed('buddy',
        r.reason === 'self' ? 'You cannot be your own buddy.' : r.reason === 'cooldown' ? 'Wait a bit before changing buddy requests.' : `You are already buddies with <@${r.buddy}>.`)] });
      return interaction.reply(r.paired
        ? { embeds: [embed('buddy paired', `${interaction.user} + ${target}\n\nMention each other when one of you goes quiet. Grow together.`)] }
        : { ephemeral: true, embeds: [embed('buddy request', `${target} has been asked.\n\nWhen they run \`/buddy set\` on you, you will be paired.`)] });
    }
    if (sub === 'show') {
      const b = db.buddy.pairs[interaction.user.id];
      return interaction.reply({ ephemeral: true, embeds: [embed('buddy', b ? `Your buddy: <@${b}>` : 'No buddy yet. Find one in #partner or use `/buddy set`.')] });
    }
    const r = buddyRemove(db.buddy, interaction.user.id); save();
    return interaction.reply({ ephemeral: true, embeds: [embed('buddy', r.removed ? 'Buddy pairing removed.' : 'There was no pairing to remove.')] });
  },
};
