import { addLooking, partnerDone, addToPartnerWaitlist } from '../lib/partner.js';
import { cardPayload } from '../lib/cardReply.js';

// /ping and /partner.
export default {
  name: 'social',
  commands: ['ping', 'partner'],
  async onCommand(interaction, ctx) {
    const { client, getDb, user, save, embed, SEP } = ctx;
    const db = getDb(), rec = user(interaction.user.id);
    if (interaction.commandName === 'ping')
      return interaction.reply(cardPayload(ctx, { flags: 64, title: 'pong',
        desc: `» Latency: **${client.ws.ping}ms**` }));
    if (interaction.commandName === 'partner') {
      const sub = interaction.options.getSubcommand();
      // Defer first (audit 101): role/post cleanup fetches can
      // pass the 3-second reply window.
      let deferred = false;
      if (interaction.deferReply) {
        deferred = true;
        await interaction.deferReply({ flags: 64 }).catch(() => {});
      }
      const respond = (payload) => deferred
        ? interaction.editReply(payload)
        : interaction.reply({ flags: 64, ...payload });
      if (sub === 'looking') {
        const added = interaction.member ? await addLooking(interaction.member, ctx, 'Used /partner looking') : false;
        addToPartnerWaitlist(getDb(), interaction.user.id); save();
        return respond(cardPayload(ctx, { title: 'partner',
          desc: `${SEP}\n\n» ${added ? 'You now have the looking-for-partner role.' : 'You already have the looking-for-partner role.'}\n\n» You are on the partner waitlist: when a new partner search appears, the bot will mention you there (one ping a week at most, waitlist lasts 14 days).\n\n» Found one? Use \`/partner found\`.\n\n${SEP}`, 
          components: ctx.buttons && ctx.channelButtons
            ? ctx.buttons(ctx.channelButtons(interaction.guild, [['Partner posts', 'partner']])) : [] }));
      }
      // found / no longer looking: role off + open partner posts closed.
      const { roleRemoved, postsClosed } = await partnerDone(interaction.guild, ctx,
        interaction.user.id, 'Partner found, or no longer looking (/partner found).');
      return respond(cardPayload(ctx, { title: 'partner',
        desc: `${SEP}\n\n» Done. ${roleRemoved ? 'Looking-for-partner role removed.' : 'You did not have the looking-for-partner role.'}` +
          `${postsClosed ? `\n\n» Closed ${postsClosed} open partner post${postsClosed > 1 ? 's' : ''}.` : ''}\n\n» Looking again later? Use \`/partner looking\` or post in #partner.\n\n${SEP}`, 
        components: ctx.buttons && ctx.channelButtons
          ? ctx.buttons(ctx.channelButtons(interaction.guild, [['Partner posts', 'partner']])) : [] }));
    }
  },
};
