import { Events } from 'discord.js';

// Welcome/leave: ONE beautiful embed in #chat (auto-delete 30s),
// ONE DM embed, autorole (member + updates), join/leave log.
// No plain-text message beside the embed, no title emoji, no timestamp.
// Discord's own system join message is suppressed in bootsetup.
export default {
  name: 'welcome',
  register(ctx) {
    const { client, config, embed, SEP, roleOf, channelOf, log, isEnabled } = ctx;
    const welcomed = new Map(); // memberId -> ts, duplicate-event guard
    const mention = (guild, key) => {
      const ch = channelOf(guild, key);
      return ch ? `<#${ch.id}>` : `#${key}`;
    };
    client.on(Events.GuildMemberAdd, async (member) => {
      if (!isEnabled('welcome') || member.user.bot) return;
      const now = Date.now();
      if (now - (welcomed.get(member.id) || 0) < 60_000) return; // never twice
      welcomed.set(member.id, now);
      for (const [id, ts] of welcomed) if (now - ts > 3_600_000) welcomed.delete(id);
      for (const key of ['member', 'updates']) {
        const r = roleOf(member.guild, key);
        if (r) await member.roles.add(r, 'Desire autorole').catch(() => {});
      }
      const g = member.guild;
      const steps =
        `📜 Read the rules in ${mention(g, 'rules')}\n\n` +
        `👋 Introduce yourself in ${mention(g, 'intro')}\n\n` +
        `🎯 Set today's one small goal in ${mention(g, 'chat')}`;
      await member.send({ embeds: [embed('Welcome to Desire',
        `${SEP}\n\n${steps}\n\n` +
        `🆘 Need help? Ask in ${mention(g, 'help')} or use \`/report\` in ${mention(g, 'cmds')}\n\n` +
        `${SEP}\n\n${config.invite ? `Save this link · ${config.invite}` : 'Get a little better every day.'}`,
        { thumbnail: member.user.displayAvatarURL() })] }).catch(() => {}); // DMs may be closed
      const ch = channelOf(g, 'welcome');
      if (ch?.isTextBased()) {
        const m = await ch.send({ embeds: [embed('Welcome to Desire',
          config.welcomeText ||
          `${member}, you are member **#${g.memberCount}**.\n\n${SEP}\n\n${steps}\n\n${SEP}\n\nA small, real community. People here actually know each other.`,
          { thumbnail: member.user.displayAvatarURL() })] }).catch(() => null);
        if (m) setTimeout(() => m.delete().catch(() => {}), 30_000);
      }
      await log(g, 'member joined', `» ${member.user.tag} (${member.id})\n» ${g.memberCount} members now`, 'join');
    });
    client.on(Events.GuildMemberRemove, async (member) => {
      if (!isEnabled('welcome') || member.user.bot) return;
      welcomed.delete(member.id);
      await member.send({ embeds: [embed('Desire',
        `${SEP}\n\nSad to see you go. The door stays open.\n\n` +
        `Whenever you are ready to get a little better again, come back.\n\n${SEP}\n\n` +
        `${config.invite ? `Rejoin · ${config.invite}` : 'The door stays open.'}`)] }).catch(() => {});
      await log(member.guild, 'member left',
        `» ${member.user.tag} (${member.id}) left\n» ${member.guild.memberCount} members remain`, 'join');
    });
  },
};
