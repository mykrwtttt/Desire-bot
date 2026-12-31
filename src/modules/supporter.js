import { Events } from 'discord.js';
import { bumpSupporter, supporterProgress } from '../lib/supporter.js';
import { progressBar } from '../lib/ui.js';
import { mergeSupporterCounts } from '../lib/stateless.js';
import { isMeaningful, contentHash, dailyCap, threadCap, ageGate } from '../lib/anticheat.js';
import { istDateString } from '../lib/social.js';
import { logger } from '../lib/logger.js';
import { cardPayload } from '../lib/cardReply.js';
import { emptyState, PANEL_COLORS } from '../lib/ui.js';
import { supporterCardPng } from '../lib/playerCard.js';
import { withRenderSlot } from '../lib/renderQueue.js';
const threadCounts = new Map();

// Supporter auto-role: 50 help contributions + 3 resources posts (targets
// changeable via /setup). Checked on activity AND on boot for everyone.
// Never removes a manually granted supporter role.
const targetOf = (ctx) => ({ helpMessages: ctx.config.supporterHelpTarget, learnPosts: ctx.config.supporterLearnTarget });
// "30 Dec 2026" in IST, for the panel's Supporter-since line.
const sinceText = (iso) => {
  const d = iso ? new Date(`${iso}T00:00:00+05:30`) : new Date();
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata',
    day: 'numeric', month: 'short', year: 'numeric' }).format(d);
};
// Thank-you panel payload (da, 2026-12-30): mention + embed image.
async function supporterPayload(ctx, member, rec, result = null) {
  return {
    allowedMentions: { parse: [], users: [member.id] },
    content: `${member}`,
    embeds: [ctx.embed('', '', { author: false,
      image: 'attachment://supporter.png', color: PANEL_COLORS.supporter,
      ...(result ? { footer:
        `Help contributions: ${result.help} · Resources shared: ${result.learn}` }
        : {}) })],
    files: [{ attachment: await withRenderSlot(async () =>
        supporterCardPng({ username: member.user.username,
          since: sinceText(rec.supporterSince) })),
      name: 'supporter.png' }],
  };
}
async function maybeGrant(member, rec, result, ctx, announce = true) {
  const r = ctx.roleOf(member.guild, 'supporter');
  if (!r) return false;
  if (member.roles.cache.has(r.id)) { // manual or earlier grant: keep, mark
    if (!rec.supporterGranted) { rec.supporterGranted = true; ctx.save(); }
    if (!rec.supporterSince && result.done) {
      rec.supporterSince = istDateString(); ctx.save(); }
    return false;
  }
  if (!result.done) return false;
  if (rec.supporterGranted) return false; // staff removed it: stays removed
  if (!await member.roles.add(r, 'supporter: help + resources target complete')
    .then(() => true).catch(() => false)) return false;
  rec.supporterGranted = true;
  rec.supporterSince ??= istDateString(); ctx.save();
  const lvl = ctx.channelOf(member.guild, 'news');
  if (announce && lvl?.isTextBased())
    await lvl.send(await supporterPayload(ctx, member, rec, result))
      .catch(() => {});
  await ctx.log(member.guild, 'supporter earned',
    `» **Member:** ${member.user.tag}\n\n» **Help:** ${result.help} · **Resources:** ${result.learn}`, 'mod');
  return true;
}
export default {
  name: 'supporter',
  commands: ['supporter'],
  register(ctx) {
    ctx.client.once(Events.ClientReady, (c) => {
      setTimeout(async () => {
        const guild = c.guilds.cache.get(ctx.config.guildId);
        if (!guild || !ctx.isEnabled('supporter')) return;
        await guild.members.fetch().catch(() => {});
        // Stateless rebuild: scan help/resources forums and rebuild
        // counts from the server itself (fresh host = nothing lost).
        try {
          const counts = {};
          const bump = (id, k) => { if (id) (counts[id] ??= { help: 0, learn: 0 })[k]++; };
          for (const [key, kind] of [['help', 'help'], ['resources', 'learn']]) {
            const forum = ctx.channelOf(guild, key);
            if (!forum?.threads) continue;
            const active = await forum.threads.fetchActive().catch(() => null);
            const archived = await forum.threads.fetchArchived({ limit: 50 }).catch(() => null);
            const threads = [...(active?.threads.values() ?? []), ...(archived?.threads.values() ?? [])];
            for (const th of threads) {
              if (th.ownerId === ctx.client.user.id) continue; // forum banner
              if (kind === 'learn') bump(th.ownerId, 'learn');
              if (kind === 'help') {
                const msgs = await th.messages.fetch({ limit: 100 }).catch(() => null);
                const perAuthor = {};
                for (const m of msgs?.values() ?? [])
                  if (!m.author.bot && !m.webhookId && m.author.id !== th.ownerId && isMeaningful(m.content,{minWords:4}) && (perAuthor[m.author.id]=(perAuthor[m.author.id]||0)+1) <= 3) bump(m.author.id, 'help');
              }
            }
          }
          for (const [id, c] of Object.entries(counts)) mergeSupporterCounts(ctx.user(id), c);
          ctx.save();
          logger.info('supporter', `forum scan rebuilt counts for ${Object.keys(counts).length} member(s)`);
        } catch (e) { logger.error('supporter-forum-scan', 'supporter forum scan', e.message); }
        for (const member of guild.members.cache.values()) {
          if (member.user.bot) continue;
          const rec = ctx.user(member.id);
          await maybeGrant(member, rec, supporterProgress(rec, targetOf(ctx)), ctx, false)
            .catch(() => {});
        }
      }, 18_000);
    });
  },
  async onMessage(msg, ctx) {
    const parentId = msg.channel.parentId || msg.channel.id;
    const helpId = ctx.channelId(msg.guild, 'help');
    if (helpId && parentId === helpId && msg.channel.id !== helpId) {
      if (msg.webhookId || msg.channel.ownerId === msg.author.id) return true; // self-reply farming
      if (!isMeaningful(msg.content, { minWords: 4 })) return true;
      if (!ageGate({ createdTimestamp: msg.author.createdTimestamp,
          joinedTimestamp: msg.member?.joinedTimestamp },
          { minAccountMs: 3 * 86_400_000, minMemberMs: 86_400_000 }).ok)
        return true;
      const rec = ctx.user(msg.author.id);
      const hash = contentHash(msg.content);
      if (hash && hash === rec.lastHelpHash) return true;
      if (!threadCap(threadCounts, `${msg.channel.id}:${msg.author.id}`, 3)) return true;
      if (!dailyCap(rec, 'helpDay', istDateString(), 10)) return true;
      rec.lastHelpHash = hash;
      await maybeGrant(msg.member, rec, bumpSupporter(rec, 'help', targetOf(ctx)), ctx); ctx.save();
    }
    return true;
  },
  async onThreadCreate(thread, ctx) {
    if (!thread.ownerId || thread.ownerId === ctx.client.user.id) return;
    const kind = thread.parentId === ctx.channelId(thread.guild, 'resources') ? 'learn'
      : thread.parentId === ctx.channelId(thread.guild, 'help') ? 'help' : null;
    if (!kind) return;
    const member = await thread.guild.members.fetch(thread.ownerId).catch(() => null);
    if (!member || member.user.bot) return;
    const rec = ctx.user(member.id);
    const titleHash = contentHash(thread.name);
    if (kind === 'learn') { // delete-repost / spam resources threads
      if (titleHash && titleHash === rec.lastLearnHash) return;
      if (!dailyCap(rec, 'learnDay', istDateString(), 1)) return;
      rec.lastLearnHash = titleHash;
    }
    if (kind === 'help') return; // asking for help is not a help contribution
    await maybeGrant(member, rec, bumpSupporter(rec, kind, targetOf(ctx)), ctx); ctx.save();
  },
  async onCommand(interaction, ctx) {
    const rec = ctx.user(interaction.user.id);
    const p = supporterProgress(rec, targetOf(ctx));
    if (p.done) {
      await interaction.deferReply({ flags: 64 }).catch(() => {});
      return interaction.editReply(
        await supporterPayload(ctx, interaction.member, rec, p));
    }
    return interaction.reply(cardPayload(ctx, { flags: 64,
      title: 'supporter progress',
      lines: [`Help ${Math.min(p.help, p.helpTarget)} / ${p.helpTarget}`,
        `Resources ${Math.min(p.learn, p.learnTarget)} / ${p.learnTarget}`,
        p.done ? 'Target complete — the supporter role is yours'
               : 'Complete both targets = supporter role, automatic'],
      desc: (!p.help && !p.learn && !p.done
          ? emptyState('No supporter progress yet.',
              'help someone in #help or share a resource — progress counts automatically.') + '\n\n'
          : '') +
        `${ctx.SEP}\n\n**Help** ${progressBar(p.help, p.helpTarget)} ${Math.min(p.help, p.helpTarget)}/${p.helpTarget}\n\n` +
        `**Resources** ${progressBar(p.learn, p.learnTarget)} ${Math.min(p.learn, p.learnTarget)}/${p.learnTarget}\n\n${ctx.SEP}\n\n` +
        (p.done ? '» target complete — the supporter role is yours'
                : '» complete both targets = supporter role, automatic') +
        `\n\n${ctx.SEP}`, 
      components: ctx.buttons && ctx.channelButtons
        ? ctx.buttons(ctx.channelButtons(interaction.guild,
            [['Help others', 'help'], ['Share resources', 'resources'], ['Bump server', 'bump']])) : [] }));
  },
};
