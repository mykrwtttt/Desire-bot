import { Events } from 'discord.js';

// Welcome/leave DM + autorole (member + updates) + join/leave log.
export default {
  name: 'welcome',
  register(ctx) {
    const { client, config, embed, SEP, roleOf, channelOf, log, isEnabled } = ctx;
    client.on(Events.GuildMemberAdd, async (member) => {
      if (!isEnabled('welcome')) return;
      for (const key of ['member', 'updates']) {
        const r = roleOf(member.guild, key);
        if (r) await member.roles.add(r, 'Desire autorole').catch(() => {});
      }
      await member.send({ embeds: [embed('Welcome to Desire',
        `${SEP}\n1. read #rules\n2. check #news\n3. introduce yourself in #intro\n` +
        `4. pick your roles from onboarding / Channels & Roles\n5. levels in #lvl\n\n` +
        `need help or want to report something? use \`/report\` in #cmds\n\n` +
        `${config.invite ? `save this link · ${config.invite}` : 'get a little better every day.'}`)] }).catch(() => {}); // DMs may be closed
      const ch = channelOf(member.guild, 'welcome');
      if (ch?.isTextBased()) { const m = await ch.send({ content: `${member}`, embeds: [embed('welcome to Desire', config.welcomeText || `Welcome ${member}\n\nRead #rules, say hello in #intro, set today's goal in #chat.`)] }).catch(() => null);
        if (m) setTimeout(() => m.delete().catch(() => {}), 30_000); }
      await log(member.guild, 'member joined', `» ${member.user.tag} (${member.id})\n» ${member.guild.memberCount} members now`, 'join');
    });
    client.on(Events.GuildMemberRemove, async (member) => {
      if (!isEnabled('welcome')) return;
      await member.send({ embeds: [embed('Desire',
        `${SEP}\n» sad to see you go. the door stays open.\n` +
        `» whenever you're ready to get a little better again, come back.\n${SEP}\n` +
        `${config.invite ? `» rejoin: ${config.invite}` : '» door stays open.'}`)] }).catch(() => {}); // may fail after leaving
      await log(member.guild, 'member left',
        `» ${member.user.tag} (${member.id}) left\n» ${member.guild.memberCount} members remain`, 'join');
    });
  },
};
