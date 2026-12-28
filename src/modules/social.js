import { istDateString } from '../lib/social.js';
import { dailyForDate } from '../lib/daily.js';
import { addLooking, partnerDone } from '../lib/partner.js';
import { UI_BUTTONS, actionButton } from '../lib/ui.js';

// /ping, /daily (quote+task view only, NO streak claim), /partner.
export default {
  name: 'social',
  commands: ['ping', 'daily', 'partner'],
  async onCommand(interaction, ctx) {
    const { client, getDb, user, save, embed, SEP } = ctx;
    const db = getDb(), rec = user(interaction.user.id);
    if (interaction.commandName === 'ping')
      return interaction.reply({ allowedMentions: { parse: [] }, ephemeral: true, embeds: [embed('pong', `» Latency: **${client.ws.ping}ms**`)] });
    if (interaction.commandName === 'daily') {
      const { quote, task } = dailyForDate(istDateString());
      return interaction.reply({ allowedMentions: { parse: [] },
        embeds: [embed('daily',
          `${SEP}\n\n**${quote}**\n\n${SEP}\n\n🎯 **Today's task**\n\n${task}\n\n${SEP}\n\n» Streak comes from #progress: post your progress there every day.\n\n${SEP}`)],
        components: ctx.buttons ? ctx.buttons([
          ...(ctx.channelButtons ? ctx.channelButtons(interaction.guild,
            [['Post progress', 'progress'], ['Find a partner', 'partner']]) : []),
          actionButton(UI_BUTTONS.streak(interaction.user.id), 'My streak')]) : [] });
    }
    if (interaction.commandName === 'partner') {
      const sub = interaction.options.getSubcommand();
      if (sub === 'looking') {
        const added = interaction.member ? await addLooking(interaction.member, ctx, 'Used /partner looking') : false;
        return interaction.reply({ allowedMentions: { parse: [] }, ephemeral: true,
          embeds: [embed('partner',
            `${SEP}\n\n» ${added ? 'You now have the looking-for-partner role.' : 'You already have the looking-for-partner role.'}\n\n» The bot will mention you when someone matching is looking.\n\n» Found one? Use \`/partner found\`.\n\n${SEP}`)],
          components: ctx.buttons && ctx.channelButtons
            ? ctx.buttons(ctx.channelButtons(interaction.guild, [['Partner posts', 'partner']])) : [] });
      }
      // found / no longer looking: role off + open partner posts closed.
      const { roleRemoved, postsClosed } = await partnerDone(interaction.guild, ctx,
        interaction.user.id, 'Partner found, or no longer looking (/partner found).');
      return interaction.reply({ allowedMentions: { parse: [] }, ephemeral: true,
        embeds: [embed('partner',
          `${SEP}\n\n» Done. ${roleRemoved ? 'Looking-for-partner role removed.' : 'You did not have the looking-for-partner role.'}` +
          `${postsClosed ? `\n\n» Closed ${postsClosed} open partner post${postsClosed > 1 ? 's' : ''}.` : ''}\n\n» Looking again later? Use \`/partner looking\` or post in #partner.\n\n${SEP}`)],
        components: ctx.buttons && ctx.channelButtons
          ? ctx.buttons(ctx.channelButtons(interaction.guild, [['Partner posts', 'partner']])) : [] });
    }
  },
};
