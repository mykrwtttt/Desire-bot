import { Events, ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { FORUMS, HELPER_ROLE, countContribution, countBump, isBumpSuccess, nextStage, dueAction, pickHelpers } from '../lib/forum.js';
import { isMeaningful } from '../lib/anticheat.js';

const forumOf = (ctx, guild, parentId) => FORUMS.find(f => ctx.channelId(guild, f) === parentId) || null;
const buttons = (kind) => [new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId(`forum:${kind}:yes`).setLabel('Yes').setStyle(ButtonStyle.Success),
  new ButtonBuilder().setCustomId(`forum:${kind}:no`).setLabel('No').setStyle(ButtonStyle.Secondary))];

async function grantRole(member, key, ctx, why) {
  const r = ctx.roleOf(member.guild, key);
  if (!r || member.roles.cache.has(r.id)) return false;
  if (!await member.roles.add(r, why).then(() => true).catch(() => false)) return false;
  const lvl = ctx.channelOf(member.guild, 'lvl');
  if (lvl?.isTextBased()) await lvl.send({ content: `${member}`,
    embeds: [ctx.embed('role earned', `**${member.user.username}** earned the **${r.name}** role\n\n${ctx.SEP}\n\n» ${why}\n\nThank you for helping Desire grow.`,
      { thumbnail: member.user.displayAvatarURL() })] }).catch(() => {});
  await ctx.log(member.guild, 'role earned', `» ${member.user.tag} · ${r.name} · ${why}`, 'mod');
  return true;
}
async function askResolved(thread, ctx) {
  const db = ctx.getDb(); db.forums ??= {};
  db.forums[thread.id] = { owner: thread.ownerId, parent: thread.parentId, stage: 'resolved', askedAt: Date.now() };
  ctx.save();
  await thread.send({ content: `<@${thread.ownerId}>`,
    embeds: [ctx.embed('is your issue resolved?', '» **Yes** — we close this post\n\n» **No** — tell us, and we will get help to you')],
    components: buttons('resolved') }).catch(() => {});
}
async function closeThread(thread, ctx, why) {
  const db = ctx.getDb(); if (db.forums) delete db.forums[thread.id]; ctx.save();
  await thread.send({ embeds: [ctx.embed('post closed', `» ${why}\n\nThank you for being here.`)] }).catch(() => {});
  await thread.setLocked(true, why).catch(() => {});
  await thread.setArchived(true, why).catch(() => {});
}
async function sweep(ctx) {
  const guild = ctx.client.guilds.cache.get(ctx.config.guildId) || ctx.client.guilds.cache.first();
  if (!guild) return;
  const db = ctx.getDb(); db.forums ??= {};
  for (const f of FORUMS) {
    const forum = ctx.channelOf(guild, f);
    const active = await forum?.threads?.fetchActive().catch(() => null);
    for (const thread of active?.threads.values() ?? []) {
      // Stateless rebuild: unknown thread -> derive, ask resolved.
      if (!db.forums[thread.id]) { await askResolved(thread, ctx); continue; }
      const st = db.forums[thread.id];
      const act = dueAction(st, Date.now());
      if (act === 'close') await closeThread(thread, ctx, 'No reply for 7 days, closing this post.');
      else if (act === 'ask-resolved') await askResolved(thread, ctx);
    }
  }
}
export default {
  name: 'forum',
  register(ctx) {
    ctx.client.once(Events.ClientReady, () => {
      setTimeout(() => sweep(ctx).catch(e => console.error('forum sweep:', e.message)), 25_000);
      setInterval(() => sweep(ctx).catch(() => {}), 6 * 60 * 60 * 1000);
    });
    // DISBOARD bump tracking: bot messages never reach onMessage, listen raw.
    ctx.client.on(Events.MessageCreate, async (msg) => {
      try {
        if (!msg.guild || msg.channelId !== ctx.channelId(msg.guild, 'bump')) return;
        if (!msg.author.bot || !/disboard/i.test(msg.author.username)) return;
        const text = [msg.content, ...msg.embeds.map(e => `${e.title || ''} ${e.description || ''}`)].join(' ');
        if (!isBumpSuccess(text)) return;
        const db = ctx.getDb(); db.bumpMsgs ??= [];
        if (db.bumpMsgs.includes(msg.id)) return;
        const user = msg.mentions.users.find(u => !u.bot);
        if (!user) return;
        db.bumpMsgs = [...db.bumpMsgs.slice(-200), msg.id];
        const rec = ctx.user(user.id);
        const { count, earned } = countBump(rec); ctx.save();
        const member = await msg.guild.members.fetch(user.id).catch(() => null);
        if (member && earned) await grantRole(member, 'supporter', ctx, `${count} bumps for Desire`);
      } catch (e) { console.error('bump track:', e.message); }
    });
  },
  async onThreadCreate(thread, ctx) {
    if (forumOf(ctx, thread.guild, thread.parentId) && thread.ownerId)
      setTimeout(() => askResolved(thread, ctx).catch(() => {}), 60_000);
  },
  async onMessage(msg, ctx) {
    const forum = forumOf(ctx, msg.guild, msg.channel.parentId);
    if (!forum || msg.channel.id === ctx.channelId(msg.guild, forum)) return true;
    if (msg.webhookId || msg.channel.ownerId === msg.author.id) return true;
    if (!isMeaningful(msg.content, { minWords: 4 })) return true;
    const rec = ctx.user(msg.author.id);
    const { count, earned } = countContribution(rec, forum); ctx.save();
    if (earned && msg.member) await grantRole(msg.member, HELPER_ROLE[forum], ctx, `${count} helpful replies in #${forum}`);
    return true;
  },
  async onButton(interaction, ctx) {
    const [ns, kind, answer] = interaction.customId.split(':');
    if (ns !== 'forum') return false;
    const thread = interaction.channel;
    const db = ctx.getDb(); db.forums ??= {};
    const st = db.forums[thread.id] || { owner: thread.ownerId, parent: thread.parentId, stage: kind, askedAt: Date.now() };
    if (interaction.user.id !== st.owner && !ctx.isStaff(interaction.member))
      return interaction.reply({ ephemeral: true, embeds: [ctx.embed('forum', 'Only the post owner can answer this.')] }), true;
    await interaction.deferUpdate().catch(() => {});
    await interaction.message.edit({ components: [] }).catch(() => {});
    const next = nextStage(kind, answer);
    if (next === 'close') { await closeThread(thread, ctx, 'Issue resolved.'); return true; }
    if (next === 'need') {
      db.forums[thread.id] = { ...st, stage: 'need', askedAt: Date.now() }; ctx.save();
      await thread.send({ content: `<@${st.owner}>`,
        embeds: [ctx.embed('do you still need help?', '» **Yes** — we will bring helpers here\n\n» **No** — we will check again in 7 days')],
        components: buttons('need') }).catch(() => {});
      return true;
    }
    if (next === 'helpers') {
      db.forums[thread.id] = { ...st, stage: 'helpers', askedAt: Date.now() }; ctx.save();
      const forum = forumOf(ctx, thread.guild, thread.parentId) || 'help';
      const role = ctx.roleOf(thread.guild, HELPER_ROLE[forum]);
      await thread.guild.members.fetch().catch(() => {});
      const members = role ? [...role.members.values()].map(m => ({ id: m.id, bot: m.user.bot, online: !!m.presence && m.presence.status !== 'offline' })) : [];
      const picked = pickHelpers(members, st.owner);
      const mentions = picked.map(p => `<@${p.id}>`).join(' ');
      await thread.send({ content: mentions || undefined,
        embeds: [ctx.embed('help needed', picked.length
          ? `${mentions}\n\n» Could you please help him figure it out? Thank you.`
          : '» No helper is online right now. We will check again soon.')] }).catch(() => {});
      return true;
    }
    // wait: check again in 7 days
    db.forums[thread.id] = { ...st, stage: 'wait', askedAt: Date.now() }; ctx.save();
    await thread.send({ embeds: [ctx.embed('no problem', '» We will ask again in 7 days.')] }).catch(() => {});
    return true;
  },
};
