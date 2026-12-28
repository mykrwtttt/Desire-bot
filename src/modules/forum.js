import { Events, ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { FORUMS, LIFECYCLE_FORUMS, HELPER_ROLE, countContribution, countBump, isBumpSuccess, nextStage, dueAction, rankMatches, promptSpec, forceTargetError } from '../lib/forum.js';
import { isMeaningful, contentHash, dailyCap, threadCap } from '../lib/anticheat.js';
import { DISBOARD_BOT_ID } from '../lib/moderation.js';
import { istDateString } from '../lib/social.js';
import { forumPromptState } from '../lib/catchup.js';
import { lookingRole, addLooking, partnerDone } from '../lib/partner.js';
import { NO_MENTIONS, userMentions, denialText } from '../lib/access.js';
import { logger } from '../lib/logger.js';

const forumOf = (ctx, guild, parentId) => FORUMS.find(f => ctx.channelId(guild, f) === parentId) || null;
const buttons = (kind) => [new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId(`forum:${kind}:yes`).setLabel('Yes').setStyle(ButtonStyle.Success),
  new ButtonBuilder().setCustomId(`forum:${kind}:no`).setLabel('No').setStyle(ButtonStyle.Secondary))];

async function grantRole(member, key, ctx, why) {
  const r = ctx.roleOf(member.guild, key);
  if (!r || member.roles.cache.has(r.id)) return false;
  if (!await member.roles.add(r, why).then(() => true).catch(() => false)) return false;
  const lvl = ctx.channelOf(member.guild, 'lvl');
  if (lvl?.isTextBased()) await lvl.send({ content: `${member}`, allowedMentions: userMentions([member.id]),
    embeds: [ctx.embed('role earned', `${ctx.SEP}\n\n**${member.user.username}** earned the **${r.name}** role\n\n${ctx.SEP}\n\n» ${why}\n\nThank you for helping Desire grow.\n\n${ctx.SEP}`,
      { thumbnail: member.user.displayAvatarURL() })] }).catch(() => {});
  await ctx.log(member.guild, 'role earned', `» **Member:** ${member.user.tag}\n\n» **Role:** ${r.name}\n\n» ${why}`, 'mod');
  return true;
}
// Shared by the timer sweep and staff force commands: posting the prompt
// resets every lifecycle timer from now (7d no-reply close, 7d re-ask).
async function ask(thread, ctx, forum) {
  const db = ctx.getDb(); db.forums ??= {};
  const spec = promptSpec(forum);
  const sent = await thread.send({ content: `<@${thread.ownerId}>`, allowedMentions: userMentions([thread.ownerId]),
    embeds: [ctx.embed(spec.title, `${ctx.SEP}\n\n${spec.lines}\n\n${ctx.SEP}`)],
    components: buttons(spec.kind) }).catch(() => null);
  if (!sent) return null; // failed prompt must not auto-close unasked
  db.forums[thread.id] = { owner: thread.ownerId, parent: thread.parentId, forum,
    stage: spec.stage, askedAt: Date.now(), promptId: sent.id };
  ctx.save();
  return sent;
}
const memberInfo = (m) => ({ id: m.id, bot: m.user.bot,
  online: !!m.presence && m.presence.status !== 'offline',
  roles: [...m.roles.cache.values()].map(r => r.name) });
async function mentionMatches(thread, ctx, st, role, title, line) {
  await thread.guild.members.fetch().catch(() => {});
  const owner = await thread.guild.members.fetch(st.owner).catch(() => null);
  const members = role ? [...role.members.values()].map(memberInfo) : [];
  const picked = rankMatches(members, st.owner, owner ? memberInfo(owner).roles : []);
  const mentions = picked.map(p => `<@${p.id}>`).join(' ');
  await thread.send({ content: mentions || undefined, allowedMentions: userMentions(picked.map(p => p.id)),
    embeds: [ctx.embed(title, `${ctx.SEP}\n\n${picked.length ? `» ${line}`
      : '» Nobody matching is around right now. We will check again soon.'}\n\n${ctx.SEP}`)] }).catch(() => {});
  return picked;
}
async function closeThread(thread, ctx, why) {
  const db = ctx.getDb(); db.forums ??= {};
  // Tombstone until archive succeeds, so sweep never re-prompts a closed post.
  db.forums[thread.id] = { ...(db.forums[thread.id] || {}), stage: 'close', askedAt: Date.now() };
  ctx.save();
  await thread.send({ allowedMentions: NO_MENTIONS, embeds: [ctx.embed('post closed', `${ctx.SEP}\n\n» ${why}\n\nThank you for being here.\n\n${ctx.SEP}`)] }).catch(() => {});
  await thread.setLocked(true, why).catch(() => {});
  const archived = await thread.setArchived(true, why).then(() => true).catch(() => false);
  if (archived) { delete db.forums[thread.id]; ctx.save(); }
}
async function sweep(ctx) {
  const guild = ctx.client.guilds.cache.get(ctx.config.guildId);
  if (!guild) return;
  const db = ctx.getDb(); db.forums ??= {};
  for (const f of FORUMS) {
    const forum = ctx.channelOf(guild, f);
    const active = await forum?.threads?.fetchActive().catch(() => null);
    for (const thread of active?.threads.values() ?? []) {
      // #resources has no lifecycle: drop any old state, never prompt there.
      if (!LIFECYCLE_FORUMS.includes(f)) {
        if (db.forums[thread.id]) { delete db.forums[thread.id]; ctx.save(); }
        continue;
      }
      // Stateless rebuild: unknown thread -> wait until it is 2 days old.
      if (!db.forums[thread.id]) {
        db.forums[thread.id] = { owner: thread.ownerId, parent: thread.parentId, forum: f,
          stage: 'new', askedAt: thread.createdTimestamp || Date.now() };
        ctx.save();
        // A #partner post means looking: role on, even if the bot was
        // offline when the post was made.
        if (f === 'partner' && thread.ownerId) {
          const owner = await guild.members.fetch(thread.ownerId).catch(() => null);
          if (owner) await addLooking(owner, ctx, 'Posted in #partner');
        }
      }
      // Catch-up: db lost but bot already asked -> restore stage from
      // thread history instead of asking the same question again.
      if (db.forums[thread.id].stage === 'new') {
        const msgs = await thread.messages.fetch({ limit: 50 }).catch(() => null);
        const restored = msgs && forumPromptState([...msgs.values()], ctx.client.user.id);
        if (restored) {
          db.forums[thread.id] = { ...db.forums[thread.id], ...restored };
          ctx.save();
        }
      }
      const st = { forum: f, ...db.forums[thread.id] };
      const act = dueAction(st, Date.now());
      // Auto-close keeps the looking-for-partner role (silence != found).
      if (act === 'close') await closeThread(thread, ctx, 'No reply for 7 days, closing this post.');
      else if (act === 'ask-resolved' || act === 'ask-partner') await ask(thread, ctx, f);
    }
  }
}
export default {
  name: 'forum',
  commands: ['partner-test', 'support-test'],
  // Staff force/test: /partner-test and /support-test run the lifecycle
  // prompt right now instead of waiting 2 days. Force resets all timers
  // from the forced prompt; test only previews, nothing is posted/changed.
  async onCommand(interaction, ctx) {
    const forum = interaction.commandName === 'partner-test' ? 'partner' : 'help';
    const spec = promptSpec(forum);
    const reply = (desc, extra = {}) => interaction.reply({ allowedMentions: { parse: [] }, ephemeral: true,
      embeds: [ctx.embed(spec.title, desc)], ...extra });
    if (!(ctx.canUse ? ctx.canUse(interaction.commandName, interaction.member) : ctx.isStaff(interaction.member)))
      return reply(denialText(interaction.commandName));
    const picked = interaction.options.getChannel('thread');
    const thread = picked || (interaction.channel?.isThread?.() ? interaction.channel : null);
    const mode = interaction.options.getString('mode') || (thread ? 'force' : 'test');
    if (mode === 'test') {
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('forumtest:yes').setLabel('Yes').setStyle(ButtonStyle.Success).setDisabled(true),
        new ButtonBuilder().setCustomId('forumtest:no').setLabel('No').setStyle(ButtonStyle.Secondary).setDisabled(true));
      return reply(`${ctx.SEP}\n\n${spec.lines}\n\n${ctx.SEP}\n\n**Test preview — nothing was posted and no timers changed.**\n\n${spec.flow}\n\nForce it with \`/${interaction.commandName} mode:force\` inside a #${forum} post, or pick the post with the thread option. Timers then run from the forced prompt: no reply closes the post in 7 days.`,
        { components: [row] });
    }
    const err = forceTargetError(forum, thread && {
      isThread: thread.isThread?.(), parentForum: forumOf(ctx, interaction.guild, thread.parentId),
      archived: thread.archived, locked: thread.locked });
    if (err) return reply(err);
    await interaction.deferReply({ ephemeral: true });
    // Refresh cleanly: disable the previous prompt's buttons so only one
    // active prompt exists, then post a fresh one with timers from now.
    const db = ctx.getDb(); db.forums ??= {};
    const oldId = db.forums[thread.id]?.promptId;
    if (oldId) await thread.messages.fetch(oldId)
      .then(m => m.edit({ components: [] })).catch(() => {});
    const sent = await ask(thread, ctx, forum);
    if (!sent) return interaction.editReply({ allowedMentions: { parse: [] }, embeds: [ctx.embed(spec.title,
      'Could not post the prompt in that post. Nothing was changed.')] });
    await ctx.log(interaction.guild, 'forum prompt forced',
      `» **Forum:** #${forum}\n\n» **Post:** <#${thread.id}>\n\n» **By:** ${interaction.user.tag}\n\n» Timers reset from now`, 'bot');
    return interaction.editReply({ allowedMentions: { parse: [] }, embeds: [ctx.embed(spec.title,
      `${ctx.SEP}\n\n» Prompt posted in <#${thread.id}> and timers reset from now.\n\n${spec.flow}\n\n${ctx.SEP}`)] });
  },
  register(ctx) {
    ctx.client.once(Events.ClientReady, () => {
      setTimeout(() => sweep(ctx).catch(e => logger.error('forum-sweep', 'forum sweep', e.message)), 25_000);
      setInterval(() => sweep(ctx).catch(() => {}), 6 * 60 * 60 * 1000);
    });
    // DISBOARD bump tracking: bot messages never reach onMessage, listen raw.
    ctx.client.on(Events.MessageCreate, async (msg) => {
      try {
        if (!msg.guild || msg.channelId !== ctx.channelId(msg.guild, 'bump')) return;
        if (msg.author.id !== DISBOARD_BOT_ID) return;
        const text = [msg.content, ...msg.embeds.map(e => `${e.title || ''} ${e.description || ''}`)].join(' ');
        if (!isBumpSuccess(text)) return;
        const db = ctx.getDb(); db.bumpMsgs ??= [];
        if (db.bumpMsgs.includes(msg.id)) return;
        let user = msg.mentions.users.find(u => !u.bot);
        if (!user) {
          const m = text.match(/<@!?(\d+)>/);
          if (m) user = await msg.client.users.fetch(m[1]).catch(() => null);
        }
        if (!user || user.bot) return;
        db.bumpMsgs = [...db.bumpMsgs.slice(-200), msg.id];
        const rec = ctx.user(user.id);
        const { count, earned } = countBump(rec); ctx.save();
        const member = await msg.guild.members.fetch(user.id).catch(() => null);
        if (member && earned) await grantRole(member, 'supporter', ctx, `${count} bumps for Desire`);
      } catch (e) { logger.error('bump-track', 'bump track', e.message); }
    });
  },
  async onThreadCreate(thread, ctx) {
    const forum = forumOf(ctx, thread.guild, thread.parentId);
    if (forum && LIFECYCLE_FORUMS.includes(forum) && thread.ownerId) {
      // First prompt after 2 days (sweep sends it), never immediately.
      const db = ctx.getDb(); db.forums ??= {};
      db.forums[thread.id] = { owner: thread.ownerId, parent: thread.parentId, forum,
        stage: 'new', askedAt: thread.createdTimestamp || Date.now() };
      ctx.save();
      // Posting in #partner obviously means looking: give the role so
      // other members' partner mentions can reach them too.
      if (forum === 'partner') {
        const owner = await thread.guild.members.fetch(thread.ownerId).catch(() => null);
        if (owner) await addLooking(owner, ctx, 'Posted in #partner');
      }
    }
  },
  async onMessage(msg, ctx) {
    const forum = forumOf(ctx, msg.guild, msg.channel.parentId);
    if (!forum || msg.channel.id === ctx.channelId(msg.guild, forum)) return true;
    if (msg.webhookId || msg.channel.ownerId === msg.author.id) return true;
    if (!isMeaningful(msg.content, { minWords: 4 })) return true;
    const rec = ctx.user(msg.author.id);
    const hash = contentHash(msg.content);
    if (hash && hash === rec.lastHelpHash) return true; // copy-paste farming
    this.helpThreads ??= new Map();
    if (!threadCap(this.helpThreads, `${msg.author.id}:${msg.channel.id}`, 3)) return true;
    if (!dailyCap(rec, 'helpDay', istDateString(), 10)) return true;
    rec.lastHelpHash = hash;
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
    if (db.forums[thread.id] && st.stage !== kind)
      return interaction.reply({ allowedMentions: { parse: [] }, ephemeral: true, embeds: [ctx.embed('forum', 'This question was already answered.')] }), true;
    if (interaction.user.id !== st.owner)
      return interaction.reply({ allowedMentions: { parse: [] }, ephemeral: true, embeds: [ctx.embed('forum', 'Only the post owner can answer this.')] }), true;
    await interaction.deferUpdate().catch(() => {});
    await interaction.message.edit({ components: [] }).catch(() => {});
    const next = nextStage(kind, answer);
    if (next === 'close') {
      db.forums[thread.id] = { ...st, stage: 'closed', askedAt: Date.now() }; ctx.save();
      await closeThread(thread, ctx, 'Issue resolved.'); return true;
    }
    if (next === 'partner-done') {
      db.forums[thread.id] = { ...st, stage: 'closed', askedAt: Date.now() }; ctx.save();
      // Found / no longer looking: role off + every open partner post
      // closed, so mentions and prompts stop for good.
      await partnerDone(thread.guild, ctx, st.owner,
        'Partner found, or no longer looking.', thread.id);
      await closeThread(thread, ctx, 'Partner found, or no longer looking. Role removed, post closed.');
      return true;
    }
    if (next === 'need') {
      db.forums[thread.id] = { ...st, forum: forumOf(ctx, thread.guild, thread.parentId) || st.forum || 'help', stage: 'need', askedAt: Date.now() }; ctx.save();
      await thread.send({ content: `<@${st.owner}>`, allowedMentions: userMentions([st.owner]),
        embeds: [ctx.embed('do you still need help?', `${ctx.SEP}\n\n» **Yes** — we will bring helpers here\n\n» **No** — we will check again in 7 days\n\n${ctx.SEP}`)],
        components: buttons('need') }).catch(() => {});
      return true;
    }
    if (next === 'helpers' || next === 'partners') {
      const forum = forumOf(ctx, thread.guild, thread.parentId) || 'help';
      db.forums[thread.id] = { ...st, forum, stage: next, askedAt: Date.now() }; ctx.save();
      if (next === 'partners') {
        // Onboarding opt-in role, whatever its exact name is in the server.
        const role = lookingRole(thread.guild, ctx);
        await mentionMatches(thread, ctx, st, role, 'partner match',
          'You match well with this member. Say hello and grow together.');
      } else {
        const role = ctx.roleOf(thread.guild, HELPER_ROLE[forum]);
        await mentionMatches(thread, ctx, st, role, 'help needed',
          'Could you please help him figure it out? Thank you.');
      }
      return true;
    }
    // wait: check again in 7 days
    db.forums[thread.id] = { ...st, forum: forumOf(ctx, thread.guild, thread.parentId) || st.forum || 'help', stage: 'wait', askedAt: Date.now() }; ctx.save();
    await thread.send({ allowedMentions: NO_MENTIONS, embeds: [ctx.embed('no problem', `${ctx.SEP}\n\n» We will ask again in 7 days.\n\n${ctx.SEP}`)] }).catch(() => {});
    return true;
  },
};
