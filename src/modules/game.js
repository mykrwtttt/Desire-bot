import { Events, ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder } from 'discord.js';
import { istDateString } from '../lib/social.js';
import { levelFromXp, levelProgress } from '../lib/xp.js';
import { hasProgressPhoto } from '../lib/streak.js';
import { progressBar, pct } from '../lib/ui.js';
import { RANKS, rankForLevel, rankRoleName, nicknameWithRank, nextRank, GOALS, questFor,
  questsFor, ensureGame, ensureQuests, completeQuest, applyPenalty, QUEST_DAILY_CAP, awardCoins, SHOP, buyPerk,
  createGuild, joinGuild, leaveGuild, guildXp, helpProofOk, replyProofOk,
  focusProofOk, GOAL_BUTTONS, tipForDay, ownedPerks, activeGoals,
  selectedGoals, toggleGoal, startGoals, promoteNextGoals } from '../lib/game.js';
import { actionButton } from '../lib/ui.js';
import { questCardPng, questOptionsCardPng, coinsCardPng } from '../lib/playerCard.js';
import { fetchCardPhoto } from '../lib/profile.js';
import { announceRankUp } from './ranks.js';
import { shopPayload, guildPayload, reuseHeader } from '../lib/systemPages.js';
import { logger } from '../lib/logger.js';
import { cardPayload } from '../lib/cardReply.js';
import { infoCardPng } from '../lib/playerCard.js';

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
async function fetchAvatar(user) {
  try {
    const url = user?.displayAvatarURL?.({ extension: 'png', size: 256 });
    if (url) {
      const res = await fetch(url);
      if (res.ok) return Buffer.from(await res.arrayBuffer());
    }
  } catch { /* placeholder initial on the card */ }
  return null;
}

async function questPayload(user, q, { done = false, note = '',
  ping = false, edit = false } = {}) {
  const avatar = await fetchAvatar(user);
  return {
    content: `<@${user.id}>`,
    allowedMentions: ping ? { parse: [], users: [user.id] } : { parse: [] },
    // Editing the options message into the quest card (and back):
    // drop the old embed/attachment so nothing stacks or duplicates.
    ...(edit ? { embeds: [], attachments: [] } : {}),
    files: [{ attachment: questCardPng({ username: user.username,
      quest: q.text, lines: q.lines, proofNote: q.proofNote,
      xp: q.xp, coins: q.coins, rank: q.rank,
      done, note, avatar }),
      name: 'quest-card.png' }],
    // No options button here: changing the goal is /quest-list
    // only (da flow). Editing in place clears old components.
    ...(edit ? { components: [] } : {}),
  };
}


// Quest options (da flow, 2026-12-30): first /quest (no goals
// yet) and /quest-list open this card — every goal choice in the
// purple frame, the selected ones ticked and lit, the rest
// muted — with the goal buttons below. Tapping a goal toggles
// it and the SAME card stays open, so a member can pick as many
// as they like, one by one. First time, **Start quest** then
// gives today's quest right away. After setup, picks are saved
// for tomorrow — today's quest never changes. Button ids carry
// the owner's id, so another member tapping them cannot change
// or replace someone else's card.
async function optionsPayload(ctx, user, rec, today, { edit = false } = {}) {
  const g = ensureGame(rec);
  promoteNextGoals(rec, today);
  const firstTime = !activeGoals(rec).length;
  const selected = selectedGoals(rec);
  const pending = !firstTime && !!g.nextGoals?.length;
  const avatar = await fetchAvatar(user);
  const rows = [firstTime
    ? [actionButton(`quest:start:${user.id}`, 'Start quest',
        'Primary', !selected.length)]
    : [actionButton(`quest:today:${user.id}`,
        "Today's quest", 'Primary')]];
  for (let k = 0; k < GOAL_BUTTONS.length; k += 4)
    rows.push(GOAL_BUTTONS.slice(k, k + 4).map(b =>
      selected.includes(b.id)
        ? actionButton(`quest:goal:${b.id}:${user.id}`,
            `✓ ${b.label}`, 'Primary')
        : actionButton(`quest:goal:${b.id}:${user.id}`, b.label)));
  const names = selected.map(id =>
    GOAL_BUTTONS.find(b => b.id === id)?.label).filter(Boolean);
  return {
    content: `<@${user.id}>`,
    allowedMentions: { parse: [] },
    ...(edit ? { attachments: [] } : {}),
    embeds: [ctx.embed('quest options', firstTime
      ? 'Tap the goals you want — pick as many as you like, tap again to remove one. This card stays open while you choose.\n\nThen tap **Start quest** and your quest arrives right away.'
      : `Tap goals to add or remove them — pick as many as you like, tap again to remove one. This card stays open while you choose.\n\nChanges start from **tomorrow's quest**. Today's quest does not change.${pending ? `\n\nSelected for tomorrow: **${names.join(', ')}**` : ''}`,
      { image: 'attachment://quest-options.png' })],
    files: [{ attachment: questOptionsCardPng({ username: user.username,
      selected, firstTime, goals: GOAL_BUTTONS,
      rank: rankForLevel(levelFromXp(rec.xp || 0)), avatar }),
      name: 'quest-options.png' }],
    components: ctx.buttons(...rows),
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
  '1. First time: `/quest` in #cmds — tap as many goals as you like (the card stays open), then **Start quest** and your quest arrives right away. Later, `/quest` shows today\'s quest list, and `/quest-list` changes your goals — new picks start from tomorrow\'s quest, today\'s list never changes.',
  '2. Every morning you get ONE quest card in this channel with your name. `/quest` in #cmds shows it again any time.',
  '3. The card is a DO THIS list of 4 tasks: a body task, tasks from your picked goals (they rotate, so every goal gets its turn), and one server task (help someone, reply to progress, or build a guild). Small note under the list: post a proof photo in #progress for each task — no proof, no XP.',
  'Tasks match your rank: E rank is about 1 hour of study, higher ranks ask more, SS up to 6 hours. Tasks rotate, so you will not get the same task day after day.',
  'Finish the whole list: +50 XP and +20 coins, paid once. Doing even one item avoids the missed-day penalty.',
  'Chat gives no XP. A progress photo in #progress earns 15-25 XP, but progress photos can level you up only once a day — after that they give no XP until tomorrow (your streak still counts). Quest XP still pays.',
  '4. XP makes your level grow slowly. Level makes your rank grow: E → D → C → B → A → S and above.',
  '5. `/profile show` — your hunter card. Flex it, share it. `/profile edit` changes the card perks you bought.',
  '6. Coins: daily quest +20, bump +10, vote +15. Spend in `/coins shop` on card bio, title, colour, ring and photo. Bought once, editing is free.',
  '7. `/guild create` — make a group with friends and level up together.',
  'Miss the whole list in a day: -20 XP once. New list tomorrow. No shame.',
].join('\n');

export default {
  name: 'game',
  commands: ['quest', 'quest-list', 'quest-test', 'coins', 'guild'],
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
          files: [{ attachment: infoCardPng({ title: 'daily quest',
            lines: ['One quest card every day', 'Do the 4 tasks, post proof',
              'No proof, no XP', tipForDay(today)] }),
            name: 'daily-quest.png' }],
          embeds: [ctx.embed('daily quest', GUIDE + '\n\n' + tipForDay(today),
            { image: 'attachment://daily-quest.png' })] }).catch(() => {});
        for (const [id, rec] of Object.entries(db.users)) {
          if (!activeGoals(rec).length) continue; // only set-up players get a quest ping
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
          { ownerId: interaction.user.id,
            owned: ownedPerks(rec).map(x => x.id) }));
      else {
        const guild = g.guild && db.guilds?.[g.guild];
        if (guild) await interaction.editReply(
          await guildPayload(ctx, db, guild, Number(page[2]),
            { reuseHeader: reuseHeader(interaction.message) }));
      }
      return true;
    }
    const shopBuy = /^shop:buy:([a-z]+)(?::([^:]+))?$/.exec(id);
    if (shopBuy) {
      const perk = SHOP.find(p => p.id === shopBuy[1]);
      if (!perk) return false;
      if (shopBuy[2] && shopBuy[2] !== interaction.user.id) {
        await interaction.reply(cardPayload(ctx, { flags: 64,
          title: 'coin shop',
          desc: 'This shop belongs to someone else. Run `/coins shop` for your own.' }));
        return true;
      }
      const owned = ownedPerks(ctx.user(interaction.user.id))
        .some(x => x.id === perk.id);
      const modal = new ModalBuilder().setCustomId(`shop:buy:${perk.id}`)
        .setTitle(owned ? `Edit ${perk.name} (free)` : `Purchase ${perk.name}`)
        .addComponents(new ActionRowBuilder().addComponents(
          new TextInputBuilder().setCustomId('value').setLabel(
            perk.id === 'colour' ? 'Colour hex, like #7c5cff'
            : perk.id === 'ring' ? 'Ring colour hex, like #7c5cff'
            : perk.id === 'photo' ? 'Photo link (https image)'
            : perk.id === 'bio' ? 'Your card bio' : 'Your card title')
            .setStyle(perk.id === 'bio' ? TextInputStyle.Paragraph : TextInputStyle.Short)
            .setRequired(true)
            .setMaxLength(perk.id === 'photo' ? 500 : perk.id === 'bio' ? 120 : 80)));
      await interaction.showModal(modal);
      return true;
    }
    // Quest options buttons: quest:today:<owner>,
    // quest:start:<owner>, quest:options:<owner>,
    // quest:goal:<goal>[:<owner>] (the owner-less form is the
    // pre-options picker, still honoured for the tapper).
    const questBtn = /^quest:(today|options|goal|start)(?::([a-z]+))?(?::([^:]+))?$/
      .exec(id);
    if (!questBtn || (questBtn[1] === 'goal') !== !!questBtn[2])
      return false;
    const [, action, goal, ownerId] = questBtn;
    if (action === 'goal' && !GOALS.includes(goal)) return false;
    if (ownerId && ownerId !== interaction.user.id) {
      await interaction.reply(cardPayload(ctx, { flags: 64,
        title: 'quest options',
        desc: `This quest card belongs to <@${ownerId}>. Run \`/quest-list\` for your own options.` }));
      return true;
    }
    // Acknowledge first: rank sync + card render can pass Discord's
    // 3-second button window, which made clicks look dead. The same
    // message edits in place: options <-> today's quest, no spam.
    await interaction.deferUpdate();
    const rec = ctx.user(interaction.user.id);
    const g = ensureGame(rec);
    const today = istDateString();
    if (action === 'options') {
      await interaction.editReply(await optionsPayload(
        ctx, interaction.user, rec, today, { edit: true }));
      ctx.save();
      return true;
    }
    // Goal tap = toggle, card stays open: first time it edits the
    // draft, after setup it edits the set saved for tomorrow.
    // Today's quest is never touched here, so no rerolling for an
    // easier list and no farming the reward by switching.
    if (action === 'goal') {
      toggleGoal(rec, goal, today);
      ctx.save();
      await interaction.editReply(await optionsPayload(
        ctx, interaction.user, rec, today, { edit: true }));
      return true;
    }
    if (action === 'start' && !activeGoals(rec).length &&
        !startGoals(rec)) {
      // Start with nothing picked: stay on the options card.
      await interaction.editReply(await optionsPayload(
        ctx, interaction.user, rec, today, { edit: true }));
      ctx.save();
      return true;
    }
    if (!activeGoals(rec).length) {
      await interaction.editReply(await optionsPayload(
        ctx, interaction.user, rec, today, { edit: true }));
      ctx.save();
      return true;
    }
    // Today's quest (or the first quest right after Start).
    const quests = todaysQuests(rec, interaction.user.id, today);
    ctx.save();
    await interaction.editReply(await questPayload(interaction.user,
      nextQuest(quests), { done: quests[0].done, edit: true }));
    if (action === 'start')
      syncRankRole(interaction.member, ctx).catch(() => {});
    return true;
  },
  async onModal(interaction, ctx) {
    const id = interaction.customId || '';
    if (!id.startsWith('shop:buy:')) return false;
    const rec = ctx.user(interaction.user.id);
    const perkId = id.split(':')[2];
    const value = interaction.fields.getTextInputValue('value');
    if (perkId === 'photo' && !(await fetchCardPhoto(value))) {
      await interaction.reply(cardPayload(ctx, { flags: 64,
        title: 'coin shop',
        desc: 'That photo link did not load as an image, so nothing was charged. Use a direct https image link.' }));
      return true;
    }
    const r = buyPerk(rec, perkId, value);
    if (!r.ok) {
      await interaction.reply(cardPayload(ctx, { flags: 64,
        title: 'coin shop', desc: r.reason === 'not-enough'
          ? `Not enough coins. This costs **${r.price}**, you have **${r.balance}**.\nEarn coins: quest +20, bump +10, vote +15.`
          : 'That value does not work. Bio/title: short text. Colour/ring: hex like #7c5cff. Photo: https image link.' }));
      return true;
    }
    ctx.save();
    await interaction.reply(cardPayload(ctx, { flags: 64,
      title: r.alreadyOwned ? 'perk updated' : 'perk added',
      desc: `**${r.perk.name}** is on your hunter card now.${r.alreadyOwned ? ' Editing is free — no coins charged.' : ''}\nCoins left: **${r.balance}**\nSee it: \`/profile show\` · Change it any time: \`/profile edit\`` }));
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
        return interaction.reply(cardPayload(ctx, { flags: 64,
          title: 'admin only',
          desc: 'Only admins can preview the quest card.' }));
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
    const reply = (title, desc, opts = {}) => interaction.reply(
      cardPayload(ctx, { title, desc, ...opts }));
    const sub = interaction.options.getSubcommand?.(false) || null; // /quest has no subcommand

    if (interaction.commandName === 'quest-list') {
      const payload = await optionsPayload(ctx, interaction.user, rec, today);
      ctx.save();
      return interaction.reply(payload);
    }
    if (interaction.commandName === 'quest') {
      // First time (no goals yet): multi-pick options, then Start
      // quest edits the message into today's quest card. After
      // setup, /quest is today's list; changing goals is
      // /quest-list (applies from tomorrow).
      if (!activeGoals(rec).length) {
        const payload = await optionsPayload(ctx, interaction.user, rec, today);
        ctx.save();
        return interaction.reply(payload);
      }
      const quests = todaysQuests(rec, interaction.user.id, today);
      ctx.save();
      return interaction.reply(await questPayload(interaction.user,
        nextQuest(quests), { done: quests[0].done }));
    }

    if (interaction.commandName === 'coins') {
      if (sub === 'shop') return interaction.reply(await shopPayload(ctx, g.coins, 0,
          { ownerId: interaction.user.id, owned: ownedPerks(rec).map(x => x.id) }));
      if (sub === 'buy') {
        const perkId = interaction.options.getString('perk', true);
        const value = interaction.options.getString('value', true);
        if (perkId === 'photo' && !(await fetchCardPhoto(value)))
          return reply('coin shop',
            'That photo link did not load as an image, so nothing was charged. Use a direct https image link.');
        const r = buyPerk(rec, perkId, value);
        if (!r.ok) return reply('coin shop',
          r.reason === 'not-enough' ? `Not enough coins. This costs **${r.price}**, you have **${r.balance}**.\nEarn coins: quest +20, bump +10, vote +15.`
            : 'That value does not work. Bio/title: short text. Colour/ring: hex like #7c5cff. Photo: https image link.');
        ctx.save();
        return reply(r.alreadyOwned ? 'perk updated' : 'perk added',
          `**${r.perk.name}** is on your hunter card now.${r.alreadyOwned ? ' Editing is free — no coins charged.' : ''}\nCoins left: **${r.balance}**\nSee it: \`/profile show\` · Change it any time: \`/profile edit\``);
      }
      return interaction.reply({ allowedMentions: { parse: [] },
        embeds: [ctx.embed('your coins',
          `🪙 **${g.coins} coins**\n\nEarn: quest complete +20 · bump +10 · vote +15\nSpend: \`/coins shop\``,
          { image: 'attachment://coins.png' })],
        files: [{ attachment: coinsCardPng({ username: interaction.user.username,
          coins: g.coins, avatar: await fetchAvatar(interaction.user) }),
          name: 'coins.png' }] });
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
