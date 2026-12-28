import { Events } from 'discord.js';
import { bumpSupporter, supporterProgress } from '../lib/supporter.js';
import { progressBar } from '../lib/ui.js';
import { mergeSupporterCounts } from '../lib/stateless.js';

// Supporter auto-role: 50 help contributions + 3 resources posts (targets
// changeable via /setup). Checked on activity AND on boot for everyone.
// Never removes a manually granted supporter role.
const targetOf = (ctx) => ({ helpMessages: ctx.config.supporterHelpTarget, learnPosts: ctx.config.supporterLearnTarget });
async function maybeGrant(member, rec, result, ctx, announce = true) {
  const r = ctx.roleOf(member.guild, 'supporter');
  if (!r) return false;
  if (member.roles.cache.has(r.id)) { // manual or earlier grant: keep, mark
    if (!rec.supporterGranted) { rec.supporterGranted = true; ctx.save(); }
    return false;
  }
  if (!result.done) return false;
  if (!await member.roles.add(r, 'supporter: help + resources target complete')
    .then(() => true).catch(() => false)) return false;
  rec.supporterGranted = true; ctx.save();
  const lvl = ctx.channelOf(member.guild, 'lvl');
  if (announce && lvl?.isTextBased()) await lvl.send({
    content: `${member}`,
    embeds: [ctx.embed('supporter earned',
      `**${member.user.username}** is now a **supporter**\n\n${ctx.SEP}\n\n` +
      `» 🆘 help contributions: ${result.help}\n\n» 📚 resources shared: ${result.learn}\n\n` +
      `Thank you for helping Desire grow.`,
      { thumbnail: member.user.displayAvatarURL() })],
  }).catch(() => {});
  await ctx.log(member.guild, 'supporter earned',
    `» ${member.user.tag} · help ${result.help} · resources ${result.learn}`, 'mod');
  return true;
}
export default {
  name: 'supporter',
  commands: ['supporter'],
  register(ctx) {
    ctx.client.once(Events.ClientReady, (c) => {
      setTimeout(async () => {
        const guild = c.guilds.cache.get(ctx.config.guildId) || c.guilds.cache.first();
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
              if (kind === 'learn') bump(th.ownerId, 'learn');
              if (kind === 'help') {
                const msgs = await th.messages.fetch({ limit: 100 }).catch(() => null);
                for (const m of msgs?.values() ?? [])
                  if (!m.author.bot && m.author.id !== th.ownerId) bump(m.author.id, 'help');
              }
            }
          }
          for (const [id, c] of Object.entries(counts)) mergeSupporterCounts(ctx.user(id), c);
          ctx.save();
          console.log(`supporter: forum scan rebuilt counts for ${Object.keys(counts).length} member(s)`);
        } catch (e) { console.error('supporter forum scan:', e.message); }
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
      const rec = ctx.user(msg.author.id);
      await maybeGrant(msg.member, rec, bumpSupporter(rec, 'help', targetOf(ctx)), ctx); ctx.save();
    }
    return true;
  },
  async onThreadCreate(thread, ctx) {
    if (!thread.ownerId) return;
    const kind = thread.parentId === ctx.channelId(thread.guild, 'resources') ? 'learn'
      : thread.parentId === ctx.channelId(thread.guild, 'help') ? 'help' : null;
    if (!kind) return;
    const member = await thread.guild.members.fetch(thread.ownerId).catch(() => null);
    if (!member || member.user.bot) return;
    const rec = ctx.user(member.id);
    await maybeGrant(member, rec, bumpSupporter(rec, kind, targetOf(ctx)), ctx); ctx.save();
  },
  async onCommand(interaction, ctx) {
    const p = supporterProgress(ctx.user(interaction.user.id), targetOf(ctx));
    return interaction.reply({ ephemeral: true, embeds: [ctx.embed('supporter progress',
      `🆘 **Help** ${progressBar(p.help, p.helpTarget)} ${p.help}/${p.helpTarget}\n\n` +
      `📚 **Resources** ${progressBar(p.learn, p.learnTarget)} ${p.learn}/${p.learnTarget}\n\n${ctx.SEP}\n\n` +
      (p.done ? '» target complete — the supporter role is yours'
              : '» complete both targets = supporter role, automatic'))] });
  },
};
