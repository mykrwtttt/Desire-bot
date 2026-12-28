import { Events, PermissionFlagsBits } from 'discord.js';

// Welcome/leave: ONE beautiful embed in #chat (auto-delete 30s),
// ONE DM embed, autorole (member + updates), join/leave log.
// No plain-text message beside the embed, no title emoji, no timestamp.
// Discord's own system join message is suppressed in bootsetup.
// Admin /welcome-test and /leave-test simulate the same messages for the
// invoker (or a chosen member) without roles or real join/leave logs.
let sendWelcomeFn, sendLeaveFn, isAdminFn;
export default {
  name: 'welcome',
  commands: ['welcome-test', 'leave-test'],
  register(ctx) {
    const { client, config, embed, SEP, roleOf, channelOf, log, isEnabled, isOwner } = ctx;
    const welcomed = new Map(); // memberId -> ts, duplicate-event guard
    const mention = (guild, key) => {
      const ch = channelOf(guild, key);
      return ch ? `<#${ch.id}>` : `#${key}`;
    };
    const stepsFor = (g) =>
      `📜 Read the rules in ${mention(g, 'rules')}\n\n` +
      `👋 Introduce yourself in ${mention(g, 'intro')}\n\n` +
      `🎯 Set today's one small goal in ${mention(g, 'chat')}`;

    async function sendWelcome(member) {
      const g = member.guild;
      const steps = stepsFor(g);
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
    }

    async function sendLeave(member) {
      const g = member.guild;
      await member.send({ embeds: [embed('See you again',
        `${SEP}\n\nSad to see you go. The door stays open.\n\n` +
        `🌱 Whenever you are ready to get a little better again, come back.\n\n${SEP}\n\n` +
        `${config.invite ? `Rejoin · ${config.invite}` : 'The door stays open.'}`,
        { thumbnail: member.user.displayAvatarURL() })] }).catch(() => {}); // DMs may be closed
      const ch = channelOf(g, 'welcome');
      if (ch?.isTextBased()) {
        const m = await ch.send({ embeds: [embed('See you again',
          `**${member.user.username}** has left Desire.\n\n${SEP}\n\n` +
          `🌱 The door stays open. Whenever you are ready, come back and keep going.\n\n` +
          `👥 **${g.memberCount}** members remain.\n\n${SEP}\n\nA small, real community. People here actually know each other.`,
          { thumbnail: member.user.displayAvatarURL() })] }).catch(() => null);
        if (m) setTimeout(() => m.delete().catch(() => {}), 30_000);
      }
    }

    sendWelcomeFn = sendWelcome;
    sendLeaveFn = sendLeave;
    isAdminFn = (member) => !!member &&
      (isOwner(member) || member.permissions.has(PermissionFlagsBits.Administrator));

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
      await sendWelcome(member);
      await log(member.guild, 'member joined',
        `» ${member.user.tag} (${member.id})\n» ${member.guild.memberCount} members now`, 'join');
    });
    client.on(Events.GuildMemberRemove, async (member) => {
      if (!isEnabled('welcome') || member.user.bot) return;
      welcomed.delete(member.id);
      await sendLeave(member);
      await log(member.guild, 'member left',
        `» ${member.user.tag} (${member.id}) left\n» ${member.guild.memberCount} members remain`, 'join');
    });
  },
  async onCommand(interaction, ctx) {
    const { embed, log } = ctx;
    if (!isAdminFn?.(interaction.member))
      return interaction.reply({ ephemeral: true,
        embeds: [embed('Desire', 'Admin only.')] });
    const target = interaction.options.getMember('user') || interaction.member;
    const isWelcome = interaction.commandName === 'welcome-test';
    await interaction.deferReply({ ephemeral: true });
    if (isWelcome) await sendWelcomeFn(target);
    else await sendLeaveFn(target);
    await log(interaction.guild, isWelcome ? 'welcome test' : 'leave test',
      `» simulated for ${target.user.tag} by ${interaction.user.tag}`, 'bot');
    return interaction.editReply({ embeds: [embed('Desire',
      `${isWelcome ? 'Welcome' : 'Leave'} test sent for ${target}. ` +
      'The channel embed deletes itself in 30 seconds.')] });
  },
};
