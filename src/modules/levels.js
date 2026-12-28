import { Events } from 'discord.js';
import { xpGain, canGainXp, levelFromXp, levelProgress, xpForLevel } from '../lib/xp.js';
import { progressBar, pct } from '../lib/ui.js';

// XP levels continuing from Lurkr, NOT scratch: on boot, members holding
// lvl 5 / lvl 10 / mod(lvl 25) roles are seeded to that level's XP if
// their record is below it. Existing higher XP is never downgraded.
// Level-ups in #lvl, role rewards, /level /rank /leaderboard.
const REWARDS = [[5, 'lvl5'], [10, 'lvl10'], [25, 'mod']];

async function seedFromRoles(guild, ctx) {
  await guild.members.fetch().catch(() => {});
  let seeded = 0;
  for (const member of guild.members.cache.values()) {
    if (member.user.bot) continue;
    let roleLevel = 0;
    for (const [lvl, key] of REWARDS) {
      const r = ctx.roleOf(guild, key);
      if (r && member.roles.cache.has(r.id)) roleLevel = Math.max(roleLevel, lvl);
    }
    const rec = ctx.user(member.id);
    const floor = xpForLevel(roleLevel);
    if (roleLevel && rec.xp < floor) { rec.xp = floor; rec.seededFromRole = roleLevel; seeded++; }
    // Grant any reward role their (seeded/existing) level already earns.
    const level = levelFromXp(rec.xp);
    for (const [lvl, key] of REWARDS) {
      const r = ctx.roleOf(guild, key);
      if (r && level >= lvl && !member.roles.cache.has(r.id))
        await member.roles.add(r, `lvl ${lvl}`).catch(() => {});
    }
  }
  if (seeded) {
    ctx.save();
    await ctx.log(guild, 'levels seeded from roles',
      `» ${seeded} member(s) continued from their Lurkr level roles — nobody restarted from zero. 🤍`);
  }
  console.log(`levels: seeded ${seeded} member(s) from level roles`);
}
function rankOf(db, id) {
  const sorted = Object.entries(db.users)
    .map(([uid, r]) => ({ uid, xp: r.xp || 0 }))
    .sort((a, b) => b.xp - a.xp);
  const i = sorted.findIndex(x => x.uid === id);
  return { position: i >= 0 ? i + 1 : sorted.length + 1, total: Math.max(sorted.length, 1), sorted };
}
export default {
  name: 'levels',
  commands: ['level', 'rank', 'leaderboard'],
  register(ctx) {
    ctx.client.once(Events.ClientReady, (c) => {
      setTimeout(async () => {
        const guild = c.guilds.cache.get(ctx.config.guildId) || c.guilds.cache.first();
        if (guild && ctx.isEnabled('levels'))
          await seedFromRoles(guild, ctx).catch(e => console.error('level seed:', e.message));
      }, 15_000);
    });
  },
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
      const p = levelProgress(rec.xp);
      const ch = channelOf(msg.guild, 'lvl');
      if (ch?.isTextBased()) await ch.send({
        content: `${msg.author}`,
        embeds: [embed('⭐ level up',
          `**${msg.author.username}** reached **level ${after}** 🤍\n\n${SEP}\n\n` +
          `${progressBar(p.intoLevel, p.intoLevel + p.neededForNext)} ${pct(p.intoLevel, p.intoLevel + p.neededForNext)}%\n\n` +
          `» ${p.xp} XP total · ${p.neededForNext} XP to level ${after + 1}\n` +
          `» keep going. get a little better every day.`,
          { thumbnail: msg.author.displayAvatarURL() })],
      }).catch(() => {});
      for (const [lvl, key] of REWARDS) {
        if (after >= lvl) { const r = roleOf(msg.guild, key); if (r) await msg.member.roles.add(r, `lvl ${lvl}`).catch(() => {}); }
      }
    }
    return true;
  },
  async onCommand(interaction, ctx) {
    const db = ctx.getDb();
    if (interaction.commandName === 'leaderboard') {
      const { sorted } = rankOf(db, interaction.user.id);
      const medals = ['🥇', '🥈', '🥉'];
      const lines = await Promise.all(sorted.slice(0, 10).map(async (x, i) => {
        const u = await ctx.client.users.fetch(x.uid).catch(() => null);
        return `${medals[i] || `**${i + 1}.**`} ${u ? u.username : `<@${x.uid}>`} — lvl ${levelFromXp(x.xp)} · ${x.xp} XP`;
      }));
      return interaction.reply({ embeds: [ctx.embed('🏆 leaderboard',
        (lines.join('\n\n') || 'Abhi koi XP ni hai. Chat karo, level badhao. 🤍') +
        `\n\n${ctx.SEP}\n» tumhari position: #${rankOf(db, interaction.user.id).position}`)] });
    }
    const target = interaction.options.getUser('user') || interaction.user;
    const p = levelProgress(ctx.user(target.id).xp);
    const { position, total } = rankOf(db, target.id);
    const span = p.intoLevel + p.neededForNext;
    return interaction.reply({ embeds: [ctx.embed(`⭐ ${target.username} · level ${p.level}`,
      `${progressBar(p.intoLevel, span)} ${pct(p.intoLevel, span)}%\n\n${ctx.SEP}\n\n` +
      `» **Rank:** #${position} of ${total}\n\n` +
      `» **XP:** ${p.xp} total\n\n` +
      `» **Next level:** ${p.neededForNext} XP to level ${p.level + 1}`,
      { thumbnail: target.displayAvatarURL() })] });
  },
};
