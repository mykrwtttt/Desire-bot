import { Events } from 'discord.js';
import { istDateString } from '../lib/social.js';
import { levelFromXp, levelProgress } from '../lib/xp.js';
import { hasProgressPhoto } from '../lib/streak.js';
import { progressBar, pct } from '../lib/ui.js';
import { RANKS, rankForLevel, rankRoleName, nicknameWithRank, nextRank, GOALS, questFor,
  ensureGame, completeQuest, applyPenalty, awardCoins, SHOP, buyPerk,
  createGuild, joinGuild, leaveGuild, guildXp, helpProofOk, replyProofOk,
  focusProofOk } from '../lib/game.js';
import { logger } from '../lib/logger.js';

// Guided game: personalized daily quest, slow ranks, coins, guilds,
// hunter card. Rewards only from verified proof — never from a claim.
const focusSince = new Map(); // userId -> joined focus voice at (ms)

async function syncRankRole(member, ctx) {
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

function todaysQuest(rec, userId, today) {
  const g = ensureGame(rec);
  applyPenalty(rec, today);
  if (!g.quest || g.quest.date !== today) g.quest = questFor(userId, today, rec);
  return g.quest;
}

async function finishQuest(msg, ctx, proof) {
  const today = istDateString(msg.createdAt || new Date());
  const rec = ctx.user(msg.author.id);
  const q = todaysQuest(rec, msg.author.id, today);
  if (q.done || q.proof !== proof) return false;
  const before = levelFromXp(rec.xp || 0);
  const r = completeQuest(rec, today);
  if (!r.ok) return false;
  ctx.save();
  const newRank = await syncRankRole(msg.member, ctx);
  const ch = ctx.channelOf(msg.guild, 'quest');
  const text = `⚔️ Quest complete, <@${msg.author.id}> — **+${r.xp} XP**, **+${r.coins} coins**` +
    (r.level > before ? `\n⭐ Level up: **level ${r.level}**` : '') +
    (newRank ? `\n🏆 New rank: **Rank ${newRank}**` : '');
  if (ch?.isTextBased())
    await ch.send({ content: text, allowedMentions: { parse: [], users: [msg.author.id] } }).catch(() => {});
  return true;
}

const GUIDE = [
  '**How Desire works**',
  '1. `/quest setup` — pick your goal. Your daily quest is made from it.',
  '2. Every day your quest comes in this channel with your name.',
  '3. Do the quest with proof (photo, help, reply, focus). You get XP + coins.',
  '4. XP makes your level grow slowly. Level makes your rank grow: E → D → C → B → A → S and above.',
  '5. `/profile` — your hunter card. Flex it, share it.',
  '6. Coins: quest +20, bump +10, vote +15. Spend in `/coins shop` on card bio, title, colour, photo.',
  '7. `/guild create` — make a group with friends and level up together.',
  'Miss a quest: -20 XP, streak restarts, new quest tomorrow. No shame.',
].join('\n');

export default {
  name: 'game',
  commands: ['quest', 'coins', 'guild'],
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
          embeds: [ctx.embed('daily quests', GUIDE)] }).catch(() => {});
        for (const [id, rec] of Object.entries(db.users)) {
          if (!rec.game?.goal) continue; // only set-up players get a quest ping
          const q = todaysQuest(rec, id, today);
          if (q.done) continue;
          await ch.send({ allowedMentions: { parse: [], users: [id] },
            content: `⚔️ <@${id}> **Your quest today:** ${q.text}\nReward: **+${q.xp} XP · +${q.coins} coins**` })
            .catch(() => {});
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
  async onCommand(interaction, ctx) {
    const db = ctx.getDb();
    const rec = ctx.user(interaction.user.id);
    const g = ensureGame(rec);
    const today = istDateString();
    const reply = (title, desc, opts = {}) => interaction.reply({
      allowedMentions: { parse: [] }, embeds: [ctx.embed(title, desc, opts)] });
    const sub = interaction.options.getSubcommand();

    if (interaction.commandName === 'quest') {
      if (sub === 'setup') {
        g.goal = interaction.options.getString('goal', true);
        g.task = (interaction.options.getString('task') || '').slice(0, 80);
        g.quest = questFor(interaction.user.id, today, rec);
        ctx.save(); await syncRankRole(interaction.member, ctx);
        return reply('you are a player now',
          `Goal saved: **${g.goal}**${g.task ? ` — ${g.task}` : ''}\n\n` +
          `⚔️ **Your quest today:** ${g.quest.text}\nReward: **+${g.quest.xp} XP · +${g.quest.coins} coins**\n\n` +
          'Do it with proof and the reward comes automatically. `/quest guide` explains everything.');
      }
      if (sub === 'guide') return reply('how desire works', GUIDE);
      if (sub === 'card') { // kept handler, command removed: /profile is the card
        const target = interaction.options.getUser('user') || interaction.user;
        const t = db.users[target.id] || {};
        const tg = t.game || {};
        const p = levelProgress(t.xp || 0);
        const rank = rankForLevel(p.level);
        const nr = nextRank(p.level);
        const guildName = tg.guild ? db.guilds?.[tg.guild]?.name : null;
        return reply(`hunter card · ${target.username}`,
          `${tg.card?.title ? `*${tg.card.title}*\n` : ''}` +
          `**Rank ${rank}** · Level ${p.level}${nr ? ` · next rank ${nr[1]} at level ${nr[0]}` : ''}\n` +
          `${progressBar(p.intoLevel, p.intoLevel + p.neededForNext)} ${pct(p.intoLevel, p.intoLevel + p.neededForNext)}%\n` +
          `» XP: **${p.xp}** · Streak: **Day ${t.progressStreak?.count || 0}** · Quests done: **${tg.questsDone || 0}**\n` +
          `» Coins: **${tg.coins || 0}** · Guild: **${guildName || 'none — /guild create'}**` +
          (tg.card?.bio ? `\n» ${tg.card.bio}` : ''),
          { thumbnail: target.displayAvatarURL(),
            ...(tg.card?.colour ? { color: tg.card.colour } : {}),
            ...(tg.card?.photo ? { image: tg.card.photo } : {}) });
      }
      // today
      if (!g.goal) return reply('start here',
        'You have no quest yet.\n\nRun `/quest setup` and pick your goal — study, fitness, habits, coding or reading.\nYour daily quest is made from your goal.');
      const q = todaysQuest(rec, interaction.user.id, today); ctx.save();
      return reply('your quest today',
        q.done ? '✅ Done for today. New quest tomorrow.\n\nCheck `/profile` to see your level and coins.'
          : `⚔️ ${q.text}\n\nReward: **+${q.xp} XP · +${q.coins} coins**\nProof is checked automatically — just do the action.`);
    }

    if (interaction.commandName === 'coins') {
      if (sub === 'shop') return reply('coin shop',
        SHOP.map(p => `**${p.name}** — ${p.price} coins\n${p.use}`).join('\n\n') +
        `\n\nYour coins: **${g.coins}**\nBuy: \`/coins buy perk:<name> value:<your text>\``);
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
      return reply(sub === 'create' ? 'guild created' : 'guild joined',
        `🛡️ **${r.guild.name}** — ${r.guild.members.length} member(s)\n` +
        'Invite friends with `/guild invite`. Quest XP of every member grows the guild.');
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
      return reply('guild invite sent', `Invite sent to **${target.username}** for guild **${guild.name}**.`);
    }
    // info
    const guild = g.guild && db.guilds?.[g.guild];
    if (!guild) return reply('guild',
      'You are not in a guild yet.\n\n`/guild create name:<name>` — make your own group.\n`/guild join name:<name>` — join a friend\'s guild.');
    const names = await Promise.all(guild.members.slice(0, 30).map(async (id) => {
      const u = ctx.client.users.cache.get(id) || await ctx.client.users.fetch(id).catch(() => null);
      return `${id === guild.leader ? '👑 ' : ''}${u ? u.username : 'member'}`;
    }));
    return reply(`guild · ${guild.name}`,
      `🛡️ **${guild.members.length} member(s)** · Guild XP: **${guildXp(db, guild)}**\n\n${names.join('\n')}`);
  },
};
