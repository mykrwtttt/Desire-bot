import { bumpSupporter, supporterProgress } from '../lib/supporter.js';

// Supporter target (default 50 #help + 3 #resources, /setup se change hota hai).
const targetOf = (ctx) => ({ helpMessages: ctx.config.supporterHelpTarget, learnPosts: ctx.config.supporterLearnTarget });
async function maybeGrant(member, rec, result, ctx) {
  if (!result.done || rec.supporterGranted) return;
  const r = ctx.roleOf(member.guild, 'supporter');
  if (r && await member.roles.add(r, 'supporter: help 50 + resources 3').then(() => true).catch(() => false)) {
    rec.supporterGranted = true; ctx.save();
    await ctx.log(member.guild, 'supporter earned',
      `» ${member.user.tag} · help ${result.help} · resources ${result.learn}`);
  }
}
export default {
  name: 'supporter',
  commands: ['supporter'],
  async onMessage(msg, ctx) {
    const parentId = msg.channel.parentId || msg.channel.id;
    const helpId = ctx.channelId(msg.guild, 'help');
    if (helpId && parentId === helpId && msg.channel.id !== helpId) {
      const rec = ctx.user(msg.author.id);
      await maybeGrant(msg.member, rec, bumpSupporter(rec, 'help', targetOf(ctx)), ctx); ctx.save();
    }
    return true;
  },
  async onThreadCreate(thread, ctx) {
    if (!thread.parentId || thread.parentId !== ctx.channelId(thread.guild, 'resources') || !thread.ownerId) return;
    const member = await thread.guild.members.fetch(thread.ownerId).catch(() => null);
    if (!member || member.user.bot) return;
    const rec = ctx.user(member.id);
    await maybeGrant(member, rec, bumpSupporter(rec, 'learn', targetOf(ctx)), ctx); ctx.save();
  },
  async onCommand(interaction, ctx) {
    const p = supporterProgress(ctx.user(interaction.user.id), targetOf(ctx));
    return interaction.reply({ ephemeral: true, embeds: [ctx.embed('supporter',
      `${ctx.SEP}\n» help ${p.help}/${p.helpTarget} messages\n» resources ${p.learn}/${p.learnTarget} posts\n` +
      (p.done ? '» target complete · supporter role milna chahiye' : '» dono complete = supporter role'))] });
  },
};
