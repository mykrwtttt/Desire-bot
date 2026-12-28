import { istDateString, buddySet, buddyRemove } from '../lib/social.js';
import { dailyForDate } from '../lib/daily.js';
import { addLooking, partnerDone } from '../lib/partner.js';

// /ping, /daily (quote+task view only, NO streak claim), /buddy, /partner.
export default {
  name: 'social',
  commands: ['ping', 'daily', 'buddy', 'partner'],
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
        if (db.buddy.pairs[interaction.user.id])
          return interaction.reply({ ephemeral: true, embeds: [embed('partner',
            `You already have a buddy: <@${db.buddy.pairs[interaction.user.id]}>.\n\nRemove the pairing first with \`/buddy remove\` if you want to look again.`)] });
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
    // buddy
    const sub = interaction.options.getSubcommand();
    if (sub === 'set') {
      const target = interaction.options.getUser('user');
      if (target.bot) return interaction.reply({ ephemeral: true, embeds: [embed('buddy', 'A bot cannot be your buddy. Pick a human.')] });
      const r = buddySet(db.buddy, interaction.user.id, target.id); save();
      if (!r.ok) return interaction.reply({ ephemeral: true, embeds: [embed('buddy',
        r.reason === 'self' ? 'You cannot be your own buddy.'
          : r.reason === 'cooldown' ? 'Wait a bit before changing buddy requests.'
          : r.reason === 'target-paired' ? `${target} already has a buddy. Pick someone who is still looking.`
          : `You are already buddies with <@${r.buddy}>.`)] });
      if (r.paired) {
        // Pairing closes the partner loop for both: role off, posts closed.
        await partnerDone(interaction.guild, ctx, interaction.user.id, 'Buddy paired.');
        await partnerDone(interaction.guild, ctx, target.id, 'Buddy paired.');
      }
      return interaction.reply(r.paired
        ? { embeds: [embed('buddy paired', `${interaction.user} + ${target}\n\nMention each other when one of you goes quiet. Grow together.`)] }
        : { ephemeral: true, embeds: [embed('buddy request', `${target} has been asked.\n\nWhen they run \`/buddy set\` on you, you will be paired.`)] });
    }
    if (sub === 'show') {
      const b = db.buddy.pairs[interaction.user.id];
      return interaction.reply({ ephemeral: true, embeds: [embed('buddy', b ? `Your buddy: <@${b}>` : 'No buddy yet. Find one in #partner or use `/buddy set`.')] });
    }
    const r = buddyRemove(db.buddy, interaction.user.id); save();
    return interaction.reply({ ephemeral: true, embeds: [embed('buddy',
      r.removed ? 'Buddy pairing removed.\n\nLooking again? Use `/partner looking` or post in #partner.'
        : 'There was no pairing to remove.')] });
  },
};
