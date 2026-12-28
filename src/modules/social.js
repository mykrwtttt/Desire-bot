import { istDateString } from '../lib/social.js';
import { dailyForDate } from '../lib/daily.js';
import { addLooking, partnerDone } from '../lib/partner.js';

// /ping, /daily (quote+task view only, NO streak claim), /partner.
export default {
  name: 'social',
  commands: ['ping', 'daily', 'partner'],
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
    if (interaction.commandName === 'partner') {
      const sub = interaction.options.getSubcommand();
      if (sub === 'looking') {
        const added = interaction.member ? await addLooking(interaction.member, ctx, 'Used /partner looking') : false;
        return interaction.reply({ ephemeral: true, embeds: [embed('partner',
          `${added ? 'You now have the looking-for-partner role.' : 'You already have the looking-for-partner role.'}\n\nThe bot will mention you when someone matching is looking. Found one? Use \`/partner found\`.`)] });
      }
      // found / no longer looking: role off + open partner posts closed.
      const { roleRemoved, postsClosed } = await partnerDone(interaction.guild, ctx,
        interaction.user.id, 'Partner found, or no longer looking (/partner found).');
      return interaction.reply({ ephemeral: true, embeds: [embed('partner',
        `Done. ${roleRemoved ? 'Looking-for-partner role removed.' : 'You did not have the looking-for-partner role.'}` +
        `${postsClosed ? `\n\nClosed ${postsClosed} open partner post${postsClosed > 1 ? 's' : ''}.` : ''}\n\nLooking again later? Use \`/partner looking\` or post in #partner.`)] });
    }
  },
};
