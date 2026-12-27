import { xpGain, canGainXp, levelFromXp, levelProgress } from '../lib/xp.js';

// XP levels: 15-25 XP/message, 60s cooldown, level-ups in #lvl,
// role rewards lvl 5 / lvl 10 / lvl 25 (mod). /level [user]
export default {
  name: 'levels',
  commands: ['level'],
  async onMessage(msg, ctx) {
    const { config, user, save, embed, SEP, roleOf, channelOf, channelId } = ctx;
    const rec = user(msg.author.id), now = Date.now();
    const excluded = config.xpExcludeIds.includes(msg.channel.id) ||
      msg.channel.id === channelId(msg.guild, 'lvl') || msg.channel.id === channelId(msg.guild, 'cmds');
    if (excluded || !canGainXp(rec.lastXpAt, now, config.xpCooldownSec * 1000)) return true;
    const before = levelFromXp(rec.xp);
    rec.xp += xpGain(); rec.lastXpAt = now; save();
    const after = levelFromXp(rec.xp);
    if (after > before) {
      const ch = channelOf(msg.guild, 'lvl');
      if (ch?.isTextBased()) await ch.send({
        content: `» ${msg.author} · lvl ${after}`,
        embeds: [embed('level up', `${SEP}\n» ${msg.author} upgraded to lvl ${after}\n» keep going. get a little better every day.`)],
      }).catch(() => {});
      for (const [lvl, key] of [[5, 'lvl5'], [10, 'lvl10'], [25, 'mod']]) {
        if (after >= lvl) { const r = roleOf(msg.guild, key); if (r) await msg.member.roles.add(r, `lvl ${lvl}`).catch(() => {}); }
      }
    }
    return true;
  },
  async onCommand(interaction, ctx) {
    const target = interaction.options.getUser('user') || interaction.user;
    const p = levelProgress(ctx.user(target.id).xp);
    return interaction.reply({ embeds: [ctx.embed('level',
      `${ctx.SEP}\n» ${target} · lvl ${p.level}\n» ${p.xp} XP · ${p.neededForNext} XP to lvl ${p.level + 1}`)] });
  },
};
