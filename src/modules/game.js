import { Events, ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder } from 'discord.js';
import { istDateString } from '../lib/social.js';
import { levelFromXp, levelProgress } from '../lib/xp.js';
import { hasProgressPhoto } from '../lib/streak.js';
import { progressBar, pct } from '../lib/ui.js';
import { RANKS, rankForLevel, rankRoleName, nicknameWithRank, nextRank, GOALS, questFor,
  questsFor, ensureGame, ensureQuests, completeQuest, applyPenalty, QUEST_DAILY_CAP, awardCoins, SHOP, buyPerk,
  createGuild, joinGuild, leaveGuild, guildXp, helpProofOk, replyProofOk,
  focusProofOk, GOAL_BUTTONS, tipForDay } from '../lib/game.js';
import { actionButton } from '../lib/ui.js';
import { questCardPng } from '../lib/playerCard.js';
import { announceRankUp } from './ranks.js';
import { shopPayload, guildPayload, reuseHeader } from '../lib/systemPages.js';
import { logger } from '../lib/logger.js';

// Guided game: personalized daily quest, slow ranks, coins, guilds,
// hunter card. Rewards only from verified proof — never from a claim.
const focusSince = new Map(); // userId -> joined focus voice at (ms)

export async function syncRankRole(member, ctx) {
  if (!member) return null;
  const level = levelFromXp(ctx.getDb().users[member.id]?.xp || 0);
  const want = rankRoleName(rankForLevel(level));
  let added = null;
  for (const [, rank] of RANKS) {
    const role = member.guild.roles.cache.find(r => r.name === rankRoleName(rank));
    if (!role) continue;
    const has = member.roles.cache.has(role.id);
    try {
      if (role.name === want && !has) { await member.roles.add(role, 'rank sync'); added = rank; }
      if (role.name !== want && has) await member.roles.remove(role, 'rank sync');
    } catch (e) { logger.error('rank-sync', member.id, e.message); }
  }
  // Bracket rank beside the name: [E] name. Owner nickname cannot be
  // changed by a bot — that failure is expected and silent.
  try {
    const wantNick = nicknameWithRank(member.displayName, rankForLevel(level));
    if (member.nickname !== wantNick && member.id !== member.guild.ownerId)
      await member.setNickname(wantNick, 'rank in name');
  } catch {}
  return added;
}

// Today's one quest list (penalty for a fully missed day first).
function todaysQuests(rec, userId, today, opts) {
  applyPenalty(rec, today);
  return ensureQuests(rec, userId, today, opts);
}
const nextQuest = (quests) => quests[0];

// Quest message (da design): first line is only the @mention, then
// the purple-frame quest card image with the round pfp top-center.
// ping=true for channel posts; interaction replies show the mention
// without pinging the player themselves.
async function questPayload(user, q, { done = false, note = '',
  ping = false } = {}) {
  let avatar = null;
  try {
    const url = user?.displayAvatarURL?.({ extension: 'png', size: 256 });
    if (url) {
      const res = await fetch(url);
      if (res.ok) avatar = Buffer.from(await res.arrayBuffer());
    }
  } catch { /* placeholder initial on the card */ }
  return {
    content: `<@${user.id}>`,
    allowedMentions: ping ? { parse: [], users: [user.id] } : { parse: [] },
    files: [{ attachment: questCardPng({ username: user.username,
      quest: q.text, lines: q.lines, proofNote: q.proofNote,
      xp: q.xp, coins: q.coins, rank: q.rank,
      done, note, avatar }),
      name: 'quest-card.png' }],
  };
}

async function finishQuest(msg, ctx, proof) {
  const today = istDateString(msg.createdAt || new Date());
  const rec = ctx.user(msg.author.id);
  const quests = todaysQuests(rec, msg.author.id, today);
  if (!quests[0]?.items?.some(i => !i.done && i.proof === proof))
    return false;
  const before = levelFromXp(rec.xp || 0);
  const rankBefore = rankForLevel(before);
  const r = completeQuest(rec, today, proof);
  if (!r.ok) return false;
  const q = r.quest;
  ctx.save();
  const newRank = await syncRankRole(msg.member, ctx);
  if (RANKS.findIndex(([, x]) => x === r.rank) >
      RANKS.findIndex(([, x]) => x === rankBefore))
    await announceRankUp(msg.guild, ctx, msg.author,
      { oldRank: rankBefore, rank: r.rank, level: r.level, xp: rec.xp })
      .catch(() => null);
  // Items tick off silently; only the finished list posts a card
  // (one quest message a day, plus this completion card).
  if (!r.complete) return true;
  const ch = ctx.channelOf(msg.guild, 'quest');
  const note = [`+${r.xp} XP · +${r.coins} coins`,
    r.level > before ? `Level up: level ${r.level}` : '',
    newRank ? `New rank: Rank ${newRank}` : ''].filter(Boolean).join('  ·  ');
  if (ch?.isTextBased())
    await ch.send(await questPayload(msg.author,
      { ...q, xp: r.xp, coins: r.coins }, { done: true, note, ping: true }))
      .catch(() => {});
  return true;
}

const GUIDE = [
  '**How Desire works**',
  '1. `/quest` in #cmds — tap a goal button. Your daily quest list is made from it.',
  '2. Every day you get ONE quest card in this channel with your name. `/quest` shows it again.',
  '3. The card is a DO THIS list of 4 tasks: a body task, a goal task, one server task (help someone, reply to progress, or build a guild), and one more task from another area. Small note under the list: post a proof photo in #progress for each task — no proof, no XP.',
  'Tasks match your rank: E rank is about 1 hour of study, higher ranks ask more, SS up to 6 hours. Tasks rotate, so you will not get the same task day after day.',
  'Finish the whole list: +50 XP and +20 coins, paid once. Doing even one item avoids the missed-day penalty.',
  'Chat gives no XP. A progress photo in #progress earns 15-25 XP, but progress photos can level you up only once a day — after that they give no XP until tomorrow (your streak still counts). Quest XP still pays.',
  '4. XP makes your level grow slowly. Level makes your rank grow: E → D → C → B → A → S and above.',
  '5. `/profile` — your hunter card. Flex it, share it.',
  '6. Coins: daily quest +20, bump +10, vote +15. Spend in `/coins shop` on card bio, title, colour, photo.',
  '7. `/guild create` — make a group with friends and level up together.',
  'Miss the whole list in a day: -20 XP once. New list tomorrow. No shame.',
].join('\n');

export default {
  name: 'game',
  commands: ['quest', 'quest-test', 'coins', 'guild'],
  register(ctx) {
    // Daily personal quest mentions in #quest, once per IST day from 8 AM.
    const tick = async () => {
      try {
        const guild = ctx.client.guilds.cache.get(ctx.config.guildId);
        if (!guild || !ctx.isEnabled('game')) return;
        const hour = Number(new Intl.DateTimeFormat('en-GB',
          { timeZone: 'Asia/Kolkata', hour: '2-digit', hour12: false }).format(new Date()));
        const today = istDateString();
        const db = ctx.getDb();
        if (hour < 8 || db.questPostedDate === today) return;
        const ch = ctx.channelOf(guild, 'quest');
        if (!ch?.isTextBased()) return;
        db.questPostedDate = today; ctx.save();
        await ch.send({ allowedMentions: { parse: [] },
          embeds: [ctx.embed('daily quest', GUIDE + '\n\n' + tipForDay(today))] }).catch(() => {});
        for (const [id, rec] of Object.entries(db.users)) {
          if (!rec.game?.goal) continue; // only set-up players get a quest ping
          const quests = todaysQuests(rec, id, today);
          const q = nextQuest(quests);
          if (q.done) continue;
          const user = guild.members.cache.get(id)?.user
            || ctx.client.users.cache.get(id)
            || await ctx.client.users.fetch(id).catch(() => null)
            || { id, username: 'member' };
          await ch.send(await questPayload(user, q,
            { ping: true })).catch(() => {});
        }
        ctx.save();
      } catch (e) { logger.error('quest-daily', e.message); }
    };
    ctx.client.once(Events.ClientReady, () => { setTimeout(tick, 15_000); setInterval(tick, 3600e3).unref?.(); });
    // Bump/vote coins: listing bot success message mentions the member.
    ctx.client.on(Events.MessageCreate, async (msg) => {
      try {
        if (!msg.author.bot || !msg.guild || msg.guild.id !== ctx.config.guildId) return;
        const text = (msg.content + ' ' + (msg.embeds?.[0]?.description || '')).toLowerCase();
        const kind = /bump/.test(text) && /done|success|bumped/.test(text) ? 'bump'
          : /vote|voted/.test(text) ? 'vote' : null;
        if (!kind) return;
        for (const user of msg.mentions.users.values()) {
          if (user.bot) continue;
          const rec = ctx.user(user.id);
          const r = awardCoins(rec, kind);
          if (r.ok) { ctx.save();
            await msg.channel.send({ allowedMentions: { parse: [], users: [user.id] },
              content: `🪙 <@${user.id}> +${r.coins} coins for the ${kind}. Balance: **${r.balance}**` }).catch(() => {}); }
        }
      } catch (e) { logger.error('coin-award', e.message); }
    });
  },
  async onVoiceState(oldS, newS, ctx) {
    const focusId = ctx.channelId(newS.guild, 'focus');
    const uid = newS.id;
    if (newS.channelId === focusId && oldS.channelId !== focusId)
      focusSince.set(uid, Date.now());
    if (oldS.channelId === focusId && newS.channelId !== focusId) {
      const since = focusSince.get(uid); focusSince.delete(uid);
      if (!since || !focusProofOk((Date.now() - since) / 60000)) return;
      const member = newS.member || oldS.member;
      if (member && !member.user.bot)
        await finishQuest({ author: member.user, member, guild: newS.guild,
          createdAt: new Date() }, ctx, 'focus-25');
    }
  },
  async onMessage(msg, ctx) {
    // Bump/vote coins: DISBOARD/Top.gg bot success message mentions the
    // member. Cooldown in awardCoins stops farming. (index.js drops bot
    // messages before modules, so this runs via register listener below.)
    if (msg.author.bot) return true;
    const inChan = (key) => { const id = ctx.channelId(msg.guild, key);
      return msg.channel.id === id || msg.channel.parentId === id; };
    if (inChan('progress') && hasProgressPhoto(msg))
      await finishQuest(msg, ctx, 'progress-photo');
    else if (inChan('help') && msg.channel.isThread?.()) {
      const starter = await msg.channel.fetchStarterMessage().catch(() => null);
      if (helpProofOk({ words: msg.content.trim().split(/\s+/).filter(Boolean).length,
        isOwnPost: starter?.author?.id === msg.author.id }))
        await finishQuest(msg, ctx, 'help-reply');
    } else if (inChan('progress') && msg.reference?.messageId) {
      const replied = await msg.channel.messages.fetch(msg.reference.messageId).catch(() => null);
      if (replyProofOk({ repliedAuthorId: replied?.author?.id, userId: msg.author.id }))
        await finishQuest(msg, ctx, 'progress-reply');
    } else if (inChan('quest') && msg.content.trim().split(/\s+/).filter(Boolean).length >= 4)
      await finishQuest(msg, ctx, 'plan-message');
    return true;
  },
  async onButton(interaction, ctx) {
    const id = interaction.customId || '';
    const page = /^(shop|guild):page:(-?\d+)$/.exec(id);
    if (page) {
      await interaction.deferUpdate();
      const db = ctx.getDb(), rec = ctx.user(interaction.user.id), g = ensureGame(rec);
      if (page[1] === 'shop')
        await interaction.editReply(await shopPayload(ctx, g.coins, Number(page[2]),
          { reuseHeader: reuseHeader(interaction.message) }));
      else {
        const guild = g.guild && db.guilds?.[g.guild];
        if (guild) await interaction.editReply(
          await guildPayload(ctx, db, guild, Number(page[2]),
            { reuseHeader: reuseHeader(interaction.message) }));
      }
      return true;
    }
    if (id.startsWith('shop:buy:')) {
      const perk = SHOP.find(p => `shop:buy:${p.id}` === id);
      if (!perk) return false;
      const modal = new ModalBuilder().setCustomId(`shop:buy:${perk.id}`)
        .setTitle(`Purchase ${perk.name}`)
        .addComponents(new ActionRowBuilder().addComponents(
          new TextInputBuilder().setCustomId('value').setLabel(
            perk.id === 'colour' ? 'Colour hex, like #7c5cff'
            : perk.id === 'photo' ? 'Photo link (https)'
            : perk.id === 'bio' ? 'Your card bio' : 'Your card title')
            .setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(200)));
      await interaction.showModal(modal);
      return true;
    }
    if (!id.startsWith('quest:goal:')) return false;
    const goal = id.split(':')[2];
    if (!GOALS.includes(goal)) return false;
    // Acknowledge first: rank sync + card render can pass Discord's
    // 3-second button window, which made clicks look dead.
    await interaction.deferReply({ flags: 64 });
    const rec = ctx.user(interaction.user.id);
    const g = ensureGame(rec);
    g.goal = goal;
    const quests = todaysQuests(rec, interaction.user.id,
      istDateString(), { regenerate: true });
    ctx.save();
    await interaction.editReply(await questPayload(interaction.user,
      nextQuest(quests), { done: quests[0].done }));
    syncRankRole(interaction.member, ctx).catch(() => {});
    return true;
  },
  async onModal(interaction, ctx) {
    const id = interaction.customId || '';
    if (!id.startsWith('shop:buy:')) return false;
    const rec = ctx.user(interaction.user.id);
    const r = buyPerk(rec, id.split(':')[2],
      interaction.fields.getTextInputValue('value'));
    if (!r.ok) {
      await interaction.reply({ flags: 64, allowedMentions: { parse: [] },
        embeds: [ctx.embed('coin shop', r.reason === 'not-enough'
          ? `Not enough coins. This costs **${r.price}**, you have **${r.balance}**.\nEarn coins: quest +20, bump +10, vote +15.`
          : 'That value does not work. Bio/title: short text. Colour: hex like #7c5cff. Photo: https image link.')] });
      return true;
    }
    ctx.save();
    await interaction.reply({ flags: 64, allowedMentions: { parse: [] },
      embeds: [ctx.embed('perk added',
        `**${r.perk.name}** is on your hunter card now.\nCoins left: **${r.balance}**\nSee it: \`/profile\``)] });
    return true;
  },
  async onCommand(interaction, ctx) {
    const db = ctx.getDb();
    // /quest-test — admin/owner only (access table + this gate, like
    // /level test). Ephemeral preview of the caller's quest card with
    // their real pfp/data. Read-only: no record is created, no quest
    // state is ensured/penalised/completed, nothing is saved, and no
    // XP, coins or rewards are granted.
    if (interaction.commandName === 'quest-test') {
      const isAdmin = ctx.isAdmin ? ctx.isAdmin(interaction.member)
        : !!ctx.canUse?.('quest-test', interaction.member);
      if (!isAdmin)
        return interaction.reply({ allowedMentions: { parse: [] }, flags: 64,
          embeds: [ctx.embed('admin only',
            'Only admins can preview the quest card.')] });
      const today = istDateString();
      const existing = db.users?.[interaction.user.id] || {};
      const stored = (Array.isArray(existing.game?.quests)
        ? existing.game.quests : [])
        .find(q => q.date === today && Array.isArray(q.items));
      // No quest stored for today yet: pure sample from the
      // caller's goal/rank, never written back.
      const quests = stored ? [stored]
        : questsFor(interaction.user.id, today, existing);
      const payload = await questPayload(interaction.user, nextQuest(quests),
        { done: quests[0].done });
      return interaction.reply({ ...payload, flags: 64,
        content: `<@${interaction.user.id}> · Quest test preview — ` +
          'no XP, coins or quest progress changed.' });
    }
    const rec = ctx.user(interaction.user.id);
    const g = ensureGame(rec);
    const today = istDateString();
    const reply = (title, desc, opts = {}) => interaction.reply({
      allowedMentions: { parse: [] }, embeds: [ctx.embed(title, desc, opts)] });
    const sub = interaction.options.getSubcommand?.(false) || null; // /quest has no subcommand

    if (interaction.commandName === 'quest') {
      // No form (da): goal buttons only. Already picked? Show today's quest.
      if (g.goal && !interaction.options?.getSubcommand?.(false)) {
        const quests = todaysQuests(rec, interaction.user.id, today);
        ctx.save();
        return interaction.reply(await questPayload(interaction.user,
          nextQuest(quests), { done: quests[0].done }));
      }
      const rows = [];
      for (let k = 0; k < GOAL_BUTTONS.length; k += 4)
        rows.push(GOAL_BUTTONS.slice(k, k + 4)
          .map(b => actionButton(`quest:goal:${b.id}`, b.label)));
      return interaction.reply({ allowedMentions: { parse: [] },
        embeds: [ctx.embed('pick your goal',
          'Tap one button. Your daily quest list will be made from it.\n\n' + tipForDay(today))],
        components: ctx.buttons(...rows) });
    }

    if (interaction.commandName === 'coins') {
      if (sub === 'shop') return interaction.reply(await shopPayload(ctx, g.coins, 0));
      if (sub === 'buy') {
        const r = buyPerk(rec, interaction.options.getString('perk', true),
          interaction.options.getString('value', true));
        if (!r.ok) return reply('coin shop',
          r.reason === 'not-enough' ? `Not enough coins. This costs **${r.price}**, you have **${r.balance}**.\nEarn coins: quest +20, bump +10, vote +15.`
            : 'That value does not work. Bio/title: short text. Colour: hex like #7c5cff. Photo: https image link.');
        ctx.save();
        return reply('perk added', `**${r.perk.name}** is on your hunter card now.\nCoins left: **${r.balance}**\nSee it: \`/profile\``);
      }
      return reply('your coins',
        `🪙 **${g.coins} coins**\n\nEarn: quest complete +20 · bump +10 · vote +15\nSpend: \`/coins shop\``);
    }

    // guild
    if (sub === 'create' || sub === 'join') {
      const name = interaction.options.getString('name', true);
      const r = sub === 'create' ? createGuild(db, interaction.user.id, name, rec)
        : joinGuild(db, interaction.user.id, name, rec);
      if (!r.ok) return reply('guild',
        { 'already-in-guild': 'You are already in a guild. `/guild leave` first.',
          'name-taken': 'That guild name is taken. Pick another name.',
          'bad-name': 'Guild name: 2-24 letters, numbers, space or dash.',
          'not-found': 'No guild with that name. Check the name, or `/guild create` your own.',
          full: 'That guild is full (30 members).' }[r.reason] || 'Something went wrong.');
      ctx.save();
      // Guild server-activity quest item proof.
      await finishQuest({ author: interaction.user,
        member: interaction.member, guild: interaction.guild,
        createdAt: new Date() }, ctx, 'guild').catch(() => {});
      await interaction.deferReply();
      return interaction.editReply(await guildPayload(ctx, db, r.guild, 0));
    }
    if (sub === 'leave') {
      const r = leaveGuild(db, interaction.user.id, rec); ctx.save();
      return reply('guild', r.ok ? `You left **${r.name}**.` : 'You are not in a guild.');
    }
    if (sub === 'invite') {
      const target = interaction.options.getUser('user', true);
      const guild = g.guild && db.guilds?.[g.guild];
      if (!guild) return reply('guild', 'Join or create a guild first: `/guild create`.');
      const ch = ctx.channelOf(interaction.guild, 'guilds') || ctx.channelOf(interaction.guild, 'quest');
      if (ch?.isTextBased())
        await ch.send({ allowedMentions: { parse: [], users: [target.id] },
          content: `🛡️ <@${target.id}> — <@${interaction.user.id}> invites you to guild **${guild.name}**. Join: \`/guild join name:${guild.name}\`` }).catch(() => {});
      await finishQuest({ author: interaction.user,
        member: interaction.member, guild: interaction.guild,
        createdAt: new Date() }, ctx, 'guild').catch(() => {});
      return reply('guild invite sent', `Invite sent to **${target.username}** for guild **${guild.name}**.`);
    }
    // info
    const guild = g.guild && db.guilds?.[g.guild];
    if (!guild) return reply('guild',
      'You are not in a guild yet.\n\n`/guild create name:<name>` — make your own group.\n`/guild join name:<name>` — join a friend\'s guild.');
    await interaction.deferReply();
    return interaction.editReply(await guildPayload(ctx, db, guild, 0));
  },
};
