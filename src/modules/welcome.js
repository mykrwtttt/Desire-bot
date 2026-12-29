import { Events, PermissionFlagsBits } from 'discord.js';
import { WELCOME_DELETE_MS, cleanWelcomeText } from '../lib/welcomeText.js';
import { grantAutoRoles } from '../lib/autorole.js';

// Welcome: exactly ONE channel message — one embed in #chat with a single
// outside mention for the ping (auto-delete 30 minutes), no plain duplicate
// and no repeated mention inside the embed. Plus exactly ONE DM guide embed
// explaining the major features (not a duplicate of the channel message).
// Leave: DM embed only, never in #chat. Autorole + join/leave log.
// No plain-text message beside the embed, no title emoji, no timestamp.
// Discord's own system join message is suppressed in bootsetup.
// Admin /welcome-test and /leave-test simulate the same messages for the
// invoker (or a chosen member) without roles or real join/leave logs.
let sendWelcomeFn, sendLeaveFn, isAdminFn;
// Server welcome design: the current embed, kept as-is.
export const WELCOME_VARIANT = 'current';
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
    async function sendWelcome(member) {
      const g = member.guild;
      const ch = channelOf(g, 'welcome');
      if (ch?.isTextBased()) {
        // Current embed kept: mention outside first, title first inside,
        // no author at the top — Desire + logo live in the footer only.
        // No member-number or intro line; the button below covers intro.
        const m = await ch.send({ content: `${member}`, allowedMentions: { parse: [], users: [member.id] },
          embeds: [embed('Welcome to the server',
            cleanWelcomeText(config.welcomeText) || SEP,
            { author: false, thumbnail: member.user.displayAvatarURL(), footer: 'Desire' })],
          components: ctx.buttons && ctx.channelButtons
            ? ctx.buttons(ctx.channelButtons(g, [['Introduce yourself', 'intro'], ['Read rules', 'rules']])) : [],
        }).catch(() => null);
        if (m) setTimeout(() => m.delete().catch(() => {}), WELCOME_DELETE_MS);
      }
      // DM guide: short and different on purpose — no noise, proof
      // over talk, help that finds you.
      await member.send({ allowedMentions: { parse: [] }, embeds: [embed('Welcome to Desire',
        `${SEP}\n\n` +
        `Most servers are noise. This one is not.\n\n` +
        `No link spam. No clutter. A small place where people actually notice when you show up — and when you stop.\n\n${SEP}\n\n` +
        `📸 **Proof, not promises** — one photo a day in ${mention(g, 'progress')} builds your streak. Text does not count. Your photo does.\n\n` +
        `💡 **Advice** — stuck on a decision? Post in ${mention(g, 'advice')} and get honest second opinions.\n\n` +
        `🆘 **Help finds you** — post in ${mention(g, 'help')}. If it is still unsolved after 2 days, the bot asks, and real helpers get mentioned for you.\n\n` +
        `🤝 **A partner who checks on you** — post in ${mention(g, 'partner')} and get matched with someone working on the same thing.\n\n` +
        `📚 **Resources** — free guides and courses shared in ${mention(g, 'resources')}.\n\n` +
        `📣 **Promotion stays separate** — links live only in ${mention(g, 'promotion')}, one post every 24 hours, so the rest of the server stays clean.\n\n` +
        `⭐ **Ranks and roles** — earn XP, climb with \`/rank\`, and unlock helper and supporter roles by actually helping and bumping.\n\n` +
        `🎫 **Private when it matters** — \`/report\` opens a private ticket with staff. Only you and staff see it.\n\n${SEP}\n\n` +
        `Start with your intro. Then post today's proof.`,
        { thumbnail: member.user.displayAvatarURL(), footer: 'Desire' })],
        components: ctx.buttons && ctx.channelButtons
          ? ctx.buttons(ctx.channelButtons(g, [['Read rules', 'rules']])) : [],
      }).catch(() => {}); // DMs may be closed
    }

    async function sendLeave(member) {
      // DM only — nothing is posted in #chat when someone leaves.
      // No text link: the Join again button below is the way back.
      await member.send({ allowedMentions: { parse: [] }, embeds: [embed('See you again',
        `${SEP}\n\n` +
        `You left Desire.\n\n` +
        `Your streak, your progress photos, your rank and the people who noticed you showing up — they stay here, waiting.\n\n` +
        `Most people quit quietly and call it a break. A few come back and finish what they started.\n\n${SEP}\n\n` +
        `🌱 Whenever you are ready to get a little better again, the door is open.`,
        { thumbnail: member.user.displayAvatarURL(), footer: 'Desire' })],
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
        ? 'The welcome message (deletes itself in 30 minutes) and DM guide were sent.'
        : 'The leave message goes to DM only.'))] });
  },
};
