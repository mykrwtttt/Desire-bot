import { Events, PermissionFlagsBits } from 'discord.js';

import { grantAutoRoles } from '../lib/autorole.js';
import { welcomeBannerFile, WELCOME_BANNER_URL } from '../lib/welcomeBanner.js';
import { savedTemplate } from '../lib/embedBuilder.js';
import { templatePayload } from './embedBuilder.js';

// Welcome (da, 2026-12-29 gamified): ONE channel message — mention +
// banner embed + quest buttons together, no repeated welcome text
// (banner says "Congratulations on becoming a Player", embed says
// welcome + first quest). Never auto-deleted.
// Plus exactly ONE DM guide embed with the same banner.
// Leave: DM embed only, never in #chat. Autorole + join/leave log.
// No plain-text message beside the embed, no title emoji, no timestamp.
// Discord's own system join message is suppressed in bootsetup.
// Admin /welcome-test and /leave-test simulate the same messages for the
// invoker (or a chosen member) without roles or real join/leave logs.
let sendWelcomeFn, sendLeaveFn, isAdminFn;
// Catch-up module reuses the exact same welcome for missed joins.
export const welcomeApi = { send: (member) => sendWelcomeFn?.(member) };
export default {
  name: 'welcome',
  commands: ['welcome-test', 'leave-test'],
  register(ctx) {
    const { client, config, embed, SEP, roleOf, channelOf, log, isEnabled, isOwner, getDb, save } = ctx;
    const welcomed = new Map(); // memberId -> ts, duplicate-event guard
    const mention = (guild, key) => {
      const ch = channelOf(guild, key);
      return ch ? `<#${ch.id}>` : `#${key}`;
    };
    const vars = (member) => ({ user: `<@${member.id}>`,
      username: member.user.username, server: member.guild.name,
      count: member.guild.memberCount,
      streak: getDb().users?.[member.id]?.streak ?? 0 });
    async function sendWelcome(member) {
      const g = member.guild;
      const ch = channelOf(g, 'welcome');
      const saved = savedTemplate(getDb(), 'welcome');
      if (saved && ch?.isTextBased()) {
        const payload = templatePayload(ctx, 'welcome', saved, vars(member), member);
        if (!saved.buttons.length && ctx.channelButtons)
          payload.components = ctx.buttons(
            ctx.channelButtons(g, [['Start quest', 'intro'], ['Read rules', 'rules']]));
        await ch.send({ content: `${member}`, ...payload,
          allowedMentions: { parse: [], users: [member.id] } }).catch(() => null);
      }
      const questButtons = ctx.channelButtons
        ? ctx.buttons(ctx.channelButtons(g, [['Start quest', 'intro'], ['Read rules', 'rules']]))
        : [];
      if (!saved && ch?.isTextBased()) {
        await ch.send({ content: `${member}`,
          embeds: [embed('Welcome to Desire',
            `Your first quest is simple: write today's one small task in ${mention(g, 'intro')}, ` +
            `finish it today, and post your progress photo in ${mention(g, 'progress')} tonight to start your streak.`,
            { image: WELCOME_BANNER_URL })],
          files: [welcomeBannerFile()],
          components: questButtons,
          allowedMentions: { parse: [], users: [member.id] } }).catch(() => null);
      }
      // DM: one short guide embed with banner — no repeated welcome line.
      await member.send({ allowedMentions: { parse: [] }, embeds: [embed('Welcome to Desire',
        `Build your streak. Level up together.\n\n` +
        `🎯 **First quest** — write today's one small task in ${mention(g, 'intro')}.\n\n` +
        `📸 **Streak** — post your progress photo in ${mention(g, 'progress')} every day.\n\n` +
        `🎧 **Silent focus** — sit in the focus voice channel and work quietly together.\n\n` +
        `🆘 **Help** — ask in ${mention(g, 'help')} when you are stuck.\n\n` +
        `🤝 **Partner** — find one person in ${mention(g, 'partner')} and check in daily.\n\n` +
        `⭐ **Levels** — earn XP, level up, unlock roles. Check with \`/streak\`.`,
        { image: WELCOME_BANNER_URL })],
        files: [welcomeBannerFile()],
        components: questButtons }).catch(() => {}); // DMs may be closed
    }

    async function sendLeave(member) {
      const saved = savedTemplate(getDb(), 'leave');
      if (saved) {
        await member.send(templatePayload(ctx, 'leave', saved, vars(member), member))
          .catch(() => {});
        return;
      }
      // DM only — nothing is posted in #chat when someone leaves.
      await member.send({ allowedMentions: { parse: [] }, embeds: [embed('See you again',
        `${SEP}\n\nSad to see you go. The door stays open.\n\n` +
        `🌱 Whenever you are ready to get a little better again, come back.\n\n${SEP}\n\n` +
        `${config.invite ? `[Click here to join again](${config.invite})` : 'The door stays open.'}`,
        { thumbnail: member.user.displayAvatarURL() })],
        components: ctx.buttons && config.invite
          ? ctx.buttons([{ kind: 'link', label: 'Join again', url: config.invite }]) : [],
      }).catch(() => {}); // DMs may be closed
    }

    sendWelcomeFn = sendWelcome;
    sendLeaveFn = sendLeave;
    isAdminFn = (member) => !!member &&
      (isOwner(member) || member.permissions.has(PermissionFlagsBits.Administrator));

    client.on(Events.GuildMemberAdd, async (member) => {
      if (!isEnabled('welcome') || member.user.bot || member.pending) return; // screening first
      const now = Date.now();
      if (now - (welcomed.get(member.id) || 0) < 60_000) return; // never twice
      welcomed.set(member.id, now);
      // Persist welcomed ids so offline catch-up never welcomes twice.
      const db = getDb(); db.catchup ??= {}; db.catchup.welcomed ??= [];
      if (!db.catchup.welcomed.includes(member.id))
        db.catchup.welcomed = [...db.catchup.welcomed.slice(-499), member.id];
      save();
      for (const [id, ts] of welcomed) if (now - ts > 3_600_000) welcomed.delete(id);
      const auto = await grantAutoRoles(member, roleOf);
      if (auto.errors.length)
        await log(member.guild, 'auto member role failed',
          `» **Member:** ${member.user.tag} (${member.id})\n\n» ${auto.errors.join('\n\n» ')}`, 'join');
      await sendWelcome(member);
      await log(member.guild, 'member joined',
        `» **Member:** ${member.user.tag} (${member.id})\n\n» **Members now:** ${member.guild.memberCount}`, 'join');
    });
    // Membership screening: role lands when they pass, not before.
    client.on(Events.GuildMemberUpdate, async (oldM, newM) => {
      if (newM.user.bot || !oldM.pending || newM.pending) return;
      const auto = await grantAutoRoles(newM, roleOf);
      await sendWelcome(newM);
      if (auto.errors.length)
        await log(newM.guild, 'auto member role failed',
          `» **Member:** ${newM.user.tag} (${newM.id})\n\n» ${auto.errors.join('\n\n» ')}`, 'join');
      await log(newM.guild, 'member joined',
        `» **Member:** ${newM.user.tag} (${newM.id}) passed screening\n\n» **Members now:** ${newM.guild.memberCount}`, 'join');
    });
    client.on(Events.GuildMemberRemove, async (member) => {
      if (!isEnabled('welcome') || member.user.bot) return;
      welcomed.delete(member.id);
      const db = getDb();
      if (db.catchup?.welcomed) { db.catchup.welcomed = db.catchup.welcomed.filter(id => id !== member.id); save(); }
      await sendLeave(member);
      await log(member.guild, 'member left',
        `» **Member:** ${member.user.tag} (${member.id}) left\n\n» **Members remain:** ${member.guild.memberCount}`, 'join');
    });
  },
  async onCommand(interaction, ctx) {
    const { embed, log } = ctx;
    if (!(ctx.canUse ? ctx.canUse(interaction.commandName, interaction.member) : isAdminFn?.(interaction.member)))
      return interaction.reply({ allowedMentions: { parse: [] }, ephemeral: true,
        embeds: [embed('admin only', 'Admin only.')] });
    const target = interaction.options.getMember('user') || interaction.member;
    const isWelcome = interaction.commandName === 'welcome-test';
    await interaction.deferReply({ ephemeral: true });
    if (isWelcome) await sendWelcomeFn(target);
    else await sendLeaveFn(target);
    await log(interaction.guild, isWelcome ? 'welcome test' : 'leave test',
      `» simulated for ${target.user.tag} by ${interaction.user.tag}`, 'bot');
    return interaction.editReply({ allowedMentions: { parse: [] }, embeds: [embed('test sent',
      `${isWelcome ? 'Welcome' : 'Leave'} test sent for **${target.user.username}**. ` +
      (isWelcome
        ? 'The banner welcome message and DM guide were sent.'
        : 'The leave message goes to DM only.'))] });
  },
};
