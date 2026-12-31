import { Events, ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, EmbedBuilder } from 'discord.js';
import { fetchAvatar } from '../lib/shared.js';
import { createHash } from 'node:crypto';
import { istDateString, graceDateFor } from '../lib/social.js';
import { proofFreshness, perceptualHash, nearDuplicateProof,
  rememberProofHash } from '../lib/proofPhoto.js';
import { ageGate } from '../lib/anticheat.js';
import { emptyState, PANEL_COLORS } from '../lib/ui.js';
import { withRenderSlot } from '../lib/renderQueue.js';
import { levelFromXp } from '../lib/xp.js';
import { hasProgressPhoto } from '../lib/streak.js';

import { RANKS, rankForLevel, rankRoleName, nicknameWithRank, GOALS, questsFor, ensureGame, ensureQuests, completeQuest, revokeQuestItem, applyPenalty, awardCoins, SHOP, buyPerk, createGuild, joinGuild, leaveGuild, renameGuild, deleteGuild, kickGuildMember, transferGuild, guildLeaderboard, guildInviteBlock, guildInviteState, GUILD_MAX, guildXp, helpProofOk, replyProofOk, focusProofOk, GOAL_BUTTONS, ownedPerks, activeGoals, selectedGoals, toggleGoal, startGoals, promoteNextGoals, rankLabel, refundGracePenalty, perkValueText } from '../lib/game.js';
import { actionButton } from '../lib/ui.js';
import { questCardPng, questOptionsCardPng, coinsCardPng, guildInviteCardPng,
  topGuildsCardPng, guildMembersCardPng } from '../lib/playerCard.js';
import { fetchCardPhoto, photoHash, isGif } from '../lib/profile.js';
import { announceRankUp } from './ranks.js';
import { DISBOARD_BOT_ID } from '../lib/moderation.js';
const TOPGG_BOT_ID = '264445053596991498';
import { shopPayload, guildPayload } from '../lib/systemPages.js';
import { logger } from '../lib/logger.js';
import { cardPayload } from '../lib/cardReply.js';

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
    const prestige = Number(ctx.getDb().users[member.id]?.game?.card?.prestige) || 0;
    const wantNick = nicknameWithRank(member.displayName, rankForLevel(level), prestige);
    if (member.nickname !== wantNick && member.id !== member.guild.ownerId)
      await member.setNickname(wantNick, 'rank in name');
  } catch {}
  return added;
}

// Today's one quest list (penalty for a fully missed day first).
function todaysQuests(rec, userId, today, opts = {}) {
  applyPenalty(rec, today);
  // A quest first opened at 8 PM IST or later is a grace day:
  // joining late must not risk the -20 XP penalty that night.
  const hour = Number(new Intl.DateTimeFormat('en-GB',
    { timeZone: 'Asia/Kolkata', hour: '2-digit', hour12: false })
    .format(new Date()));
  const grace = today === istDateString() && hour >= 20;
  return ensureQuests(rec, userId, today, { ...opts, grace });
}
const nextQuest = (quests) => quests[0];

// Quest message (da design): first line is only the @mention, then
// the purple-frame quest card image with the round pfp top-center.
// ping=true for channel posts; interaction replies show the mention
// without pinging the player themselves.

async function questPayload(user, q, { done = false, note = '',
  ping = false, edit = false, prestige = 0 } = {}) {
  return withRenderSlot(async () => {
  const avatar = await fetchAvatar(user);
  return {
    content: `<@${user.id}>`,
    allowedMentions: ping ? { parse: [], users: [user.id] } : { parse: [] },
    // Mention on top + ONE embed with the card image (da,
    // 2026-12-30), embed color matching the card art. Editing
    // clears the old attachment so nothing stacks/duplicates.
    ...(edit ? { attachments: [] } : {}),
    embeds: [new EmbedBuilder().setColor(PANEL_COLORS.quest)
      .setImage('attachment://quest-card.png')
      // Full task list: da's panel Task bar only fits short
      // clauses, so the exact tasks ride here (not a duplicate).
      .setDescription((q.lines || []).length
        ? (q.lines || []).map((l, i) =>
            `${done || q.items?.[i]?.done ? '✓' : `${i + 1}.`} ${l}`)
            .join('\n') +
          (!done && q.proofNote ? `\n\n${q.proofNote}` : '')
        : null)],
    files: [{ attachment: questCardPng({ username: user.username,
      quest: q.text, lines: q.lines, proofNote: q.proofNote,
      xp: q.xp, coins: q.coins, rank: rankLabel(q.rank, prestige),
      doneFlags: (q.items || []).map(i => !!i.done),
      done, note, avatar }),
      name: 'quest-card.png' }],
    // No options button here: changing the goal is /quest-list
    // only (da flow). Editing in place clears old components.
    ...(edit ? { components: [] } : {}),
  };
  });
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
  return withRenderSlot(() => optionsPayloadInner(ctx, user, rec, today, { edit }));
}
async function optionsPayloadInner(ctx, user, rec, today, { edit = false } = {}) {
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
  const perRow = GOAL_BUTTONS.length > 16 ? 5 : 4;
  for (let k = 0; k < GOAL_BUTTONS.length; k += perRow)
    rows.push(GOAL_BUTTONS.slice(k, k + perRow).map(b =>
      selected.includes(b.id)
        ? actionButton(`quest:goal:${b.id}:${user.id}`,
            `✓ ${b.label}`, 'Primary')
        : actionButton(`quest:goal:${b.id}:${user.id}`, b.label)));
  return {
    content: `<@${user.id}>`,
    allowedMentions: { parse: [] },
    ...(edit ? { attachments: [] } : {}),
    // QUEST LIST panel: mention + embed image, goal buttons below.
    embeds: [new EmbedBuilder().setColor(PANEL_COLORS.questList)
      .setImage('attachment://quest-options.png')],
    files: [{ attachment: questOptionsCardPng({ username: user.username,
      selected, firstTime, goals: GOAL_BUTTONS,
      rank: rankLabel(rankForLevel(levelFromXp(rec.xp || 0)),
        Number(rec.game?.card?.prestige) || 0), avatar }),
      name: 'quest-options.png' }],
    components: ctx.buttons(...rows),
  };
}

export async function finishQuest(msg, ctx, proof, proofKey = null, kind = null,
    proofMeta = null) {
  const when = msg.createdAt || new Date();
  const today = istDateString(when);
  const rec = ctx.user(msg.author.id);
  // No goals picked yet = no quest exists. A photo/help/guild
  // action before setup must not create and complete a default
  // quest the member never chose.
  if (!activeGoals(rec).length) return false;
  // Midnight grace (audit 96): proof in the first 2 hours after
  // IST midnight counts for yesterday's unfinished list first,
  // before today's quest/penalty runs. If yesterday was already
  // charged the -20, completing an item refunds that day.
  const graceDate = graceDateFor(when);
  const graceQuest = graceDate && (rec.game?.quests || [])
    .find(q => q.date === graceDate && Array.isArray(q.items) &&
      q.items.some(i => !i.done && i.proof === proof &&
        (!kind || i.kind === kind)));
  const targetDate = graceQuest ? graceDate : today;
  const quests = graceQuest ? [graceQuest]
    : todaysQuests(rec, msg.author.id, today);
  if (!quests[0]?.items?.some(i => !i.done && i.proof === proof &&
      (!kind || i.kind === kind)))
    return false;
  const before = levelFromXp(rec.xp || 0);
  const rankBefore = rankForLevel(before);
  const r = completeQuest(rec, targetDate, proof, proofKey, kind);
  if (!r.ok) return false;
  if (graceQuest) refundGracePenalty(rec, graceDate);
  if (msg.id) r.item.proofMsgId = msg.id;
  // Proof metadata retained for staff spot-check (audit 19/104).
  if (proofMeta) r.item.proofMeta = { ...proofMeta, msgId: msg.id || null,
    channelId: msg.channel?.id || null, at: Date.now() };
  const q = r.quest;
  ctx.save();
  const newRank = await syncRankRole(msg.member, ctx);
  if (RANKS.findIndex(([, x]) => x === r.rank) >
      RANKS.findIndex(([, x]) => x === rankBefore))
    await announceRankUp(msg.guild, ctx, msg.author,
      { oldRank: rankBefore, rank: r.rank, level: r.level, xp: rec.xp })
      .catch(() => null);
  // Each finished task gets a tick reaction on its proof (the
  // share XP/coins already paid); only the finished list posts
  // a card (one quest message a day, plus this completion card).
  if (msg.react) await msg.react('✅').catch(() => {});
  if (!r.complete) return true;
  const ch = ctx.channelOf(msg.guild, 'quest');
  const note = [`+${r.totalXp ?? r.xp} XP · +${r.totalCoins ?? r.coins} coins in total`,
    r.level > before ? `Level up: level ${r.level}` : '',
    newRank ? `New rank: Rank ${newRank}` : ''].filter(Boolean).join('  ·  ');
  if (ch?.isTextBased())
    await ch.send(await questPayload(msg.author,
      { ...q, xp: r.totalXp ?? r.xp, coins: r.totalCoins ?? r.coins },
      { done: true, note, ping: true,
        prestige: Number(rec.game?.card?.prestige) || 0 }))
      .catch(() => {});
  return true;
}

// Old morning guide embeds (removed 2026-12-30, explained in the
// entrance Guide instead): the bot's own message in #quest whose
// embed starts "**How Desire works**". Quest cards are a mention +
// image with no embed, so they can never match; member messages
// never match either (author must be the bot).
export function isOldQuestGuideMessage(m, botId) {
  if (!m || m.author?.id !== botId) return false;
  return (m.embeds || []).some(e =>
    String(e.description || '').trimStart()
      .startsWith('**How Desire works**'));
}

// One scan per boot: delete every old guide embed still sitting in
// #quest (today's and earlier days'), newest 500 messages. Nothing
// else in the channel is touched.
export async function cleanupOldQuestGuides(guild, ctx) {
  const ch = ctx.channelOf(guild, 'quest');
  if (!ch?.isTextBased() || !ch.messages?.fetch) return 0;
  let deleted = 0, before;
  for (let page = 0; page < 5; page++) {
    const hist = await ch.messages.fetch(
      { limit: 100, ...(before ? { before } : {}) }).catch(() => null);
    const msgs = [...(hist?.values?.() || [])];
    if (!msgs.length) break;
    for (const m of msgs)
      if (isOldQuestGuideMessage(m, ctx.client.user.id) &&
          await m.delete().then(() => true).catch(() => false))
        deleted++;
    before = msgs.at(-1).id;
    if (msgs.length < 100) break;
  }
  return deleted;
}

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
        // Track who already got today's card; the day is marked
        // done only after the loop, so a crash/send failure
        // mid-loop retries the rest next tick instead of nobody
        // getting a card that day.
        if (db.questPostedFor?.date !== today)
          db.questPostedFor = { date: today, ids: [] };
        // No guide embed here (da, 2026-12-30): the quest system
        // is explained in the entrance Guide. Morning = quest
        // cards only.
        for (const [id, rec] of Object.entries(db.users)) {
          if (!activeGoals(rec).length) continue; // only set-up players get a quest ping
          if (db.questPostedFor.ids.includes(id)) continue;
          try {
            const quests = todaysQuests(rec, id, today);
            const q = nextQuest(quests);
            if (q.done) { db.questPostedFor.ids.push(id); continue; }
            const user = guild.members.cache.get(id)?.user
              || ctx.client.users.cache.get(id)
              || await ctx.client.users.fetch(id).catch(() => null)
              || { id, username: 'member' };
            await ch.send(await questPayload(user, q, { ping: true,
              prestige: Number(rec.game?.card?.prestige) || 0 }));
            db.questPostedFor.ids.push(id);
            ctx.save(); // crash after this cannot re-ping them
            // Penalty may have dropped their rank: sync role/nick.
            const m = guild.members.cache.get(id);
            if (m) await syncRankRole(m, ctx).catch(() => {});
          } catch (e) {
            // One member's card failing never stops the rest.
            logger.error('quest-daily-user', id, e.message);
          }
        }
        db.questPostedDate = today;
        ctx.save();
      } catch (e) { logger.error('quest-daily', e.message); }
    };
    // Proof message deleted -> that task un-ticks; if the quest
    // reward was already paid, it is taken back (floor 0).
    ctx.client.on(Events.MessageDelete, async (msg) => {
      try {
        if (!msg?.id || msg.guild?.id !== ctx.config.guildId) return;
        const db = ctx.getDb();
        for (const rec of Object.values(db.users || {})) {
          const q = rec.game?.quests?.find(x => Array.isArray(x.items) &&
            x.items.some(i => i.done && i.proofMsgId === msg.id));
          if (!q) continue;
          const item = q.items.find(i => i.done && i.proofMsgId === msg.id);
          revokeQuestItem(rec, q, item);
          ctx.save();
          break;
        }
      } catch (e) { logger.error('proof-delete', e.message); }
    });
    // Member leaves the server: leave their guild too, leader
    // passes on, empty guild is removed — no stuck guilds.
    ctx.client.on(Events.GuildMemberRemove, async (member) => {
      try {
        if (member.guild.id !== ctx.config.guildId || member.user.bot) return;
        const db = ctx.getDb(), rec = db.users?.[member.id];
        if (rec?.game?.guild) { leaveGuild(db, member.id, rec); ctx.save(); }
      } catch (e) { logger.error('guild-leave-cleanup', e.message); }
    });
    // Manual nickname change: put the rank back right away.
    ctx.client.on(Events.GuildMemberUpdate, async (oldM, newM) => {
      try {
        if (newM.guild.id !== ctx.config.guildId || newM.user.bot) return;
        if (oldM.nickname === newM.nickname) return;
        const level = levelFromXp(ctx.getDb().users[newM.id]?.xp || 0);
        const prestige = Number(ctx.getDb().users[newM.id]?.game?.card?.prestige) || 0;
        if (newM.nickname !== nicknameWithRank(newM.displayName,
            rankForLevel(level), prestige))
          await syncRankRole(newM, ctx);
      } catch {}
    });
    ctx.client.once(Events.ClientReady, () => {
      // Delete the old guide embed(s) left in #quest, then the
      // normal morning quest cards.
      setTimeout(async () => {
        const guild = ctx.client.guilds.cache.get(ctx.config.guildId);
        if (guild && ctx.isEnabled('game'))
          await cleanupOldQuestGuides(guild, ctx)
            .catch(e => logger.error('quest-guide-cleanup', e.message));
      }, 10_000);
      setTimeout(tick, 15_000); setInterval(tick, 600e3).unref?.();
    });
    // Bump/vote coins: listing bot success message mentions the member.
    ctx.client.on(Events.MessageCreate, async (msg) => {
      try {
        // Only the real DISBOARD / Top.gg bots pay coins — any
        // other bot/webhook saying "bump done" pays nothing.
        if (![DISBOARD_BOT_ID, TOPGG_BOT_ID].includes(msg.author.id) ||
            !msg.guild || msg.guild.id !== ctx.config.guildId) return;
        const text = (msg.content + ' ' + (msg.embeds?.[0]?.description || '')).toLowerCase();
        const kind = /bump/.test(text) && /done|success|bumped/.test(text) ? 'bump'
          : /vote|voted/.test(text) ? 'vote' : null;
        if (!kind) return;
        for (const user of msg.mentions.users.values()) {
          if (user.bot) continue;
          // Farmable coins need a 3-day-old account (audit 103):
          // a fresh alt bumping for coins earns nothing.
          if (!ageGate({ createdTimestamp: user.createdTimestamp },
              { minAccountMs: 3 * 86_400_000 }).ok) continue;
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
    if (inChan('progress') && hasProgressPhoto(msg)) {
      // One distinct photo completes one task. The content hash
      // stops the same photo (re-uploaded, renamed) counting
      // again; EXIF date + perceptual hash stop clearly-old and
      // cropped/recompressed re-uploads (audit 19/104). What the
      // photo shows still cannot be verified without a vision
      // service — caption claim + retained proof metadata are
      // the staff spot-check trail.
      const atts = [...(msg.attachments?.values?.() || [])]
        .filter(a => hasProgressPhoto([a])).slice(0, 4);
      const caption = String(msg.content || '').toLowerCase();
      const kinds = ['body', 'fitness', 'study', 'chess', 'habits',
        'coding', 'reading', 'discipline', 'music', 'language',
        'business', 'art', 'exam', 'writing', 'money', 'mindfulness'];
      const named = kinds.find(k =>
        new RegExp(`\\b${k}\\b`).test(caption));
      let rejected = null;
      for (const att of atts) {
        let key = null, buf = null;
        try {
          if (!att.size || att.size <= 20 * 1024 * 1024) {
            const res = await fetch(att.url,
              { signal: AbortSignal.timeout(8000) });
            if (res.ok) {
              buf = Buffer.from(await res.arrayBuffer());
              if (buf.length) key = 'photo:' +
                createHash('sha256').update(buf).digest('hex');
            }
          }
        } catch { /* no key: still counts once via item state */ }
        const rec = ctx.user(msg.author.id);
        const fresh = buf ? proofFreshness(buf) : { status: 'unknown' };
        const phash = buf ? perceptualHash(buf) : null;
        if (fresh.status === 'stale') { rejected = 'stale'; continue; }
        if (nearDuplicateProof(rec.game?.proofHashes, phash)) {
          rejected = 'duplicate'; continue;
        }
        // Brew photo check (da, 2026-12-31): queue for Brew,
        // tick only after Brew matches photo to today's task.
        if (process.env.BREW_PHOTO_CHECK === '1') {
          const db = ctx.getDb();
          db.photoQueue = db.photoQueue || [];
          if (!db.photoQueue.some(q => q.msgId === msg.id)) {
            const rec2 = ctx.user(msg.author.id);
            const quest = (rec2.game?.quests || []).find(q => q.date === istDateString());
            db.photoQueue.push({ id: msg.id, msgId: msg.id,
              userId: msg.author.id, tag: msg.author.tag,
              channelId: msg.channel.id, url: att.url,
              tasks: (quest?.items || []).filter(i => !i.done)
                .map(i => ({ kind: i.kind, text: i.text || i.title || '' })),
              key, named: named || null, at: Date.now(),
              proofMeta: { capturedAt: fresh.capturedAt || null,
                freshness: fresh.status, phash } });
            ctx.save();
            logger.info('photo-check', `queued ${msg.author.tag} ${msg.id}`);
          }
          continue;
        }
        const ticked = await finishQuest(msg, ctx, 'progress-photo',
          key, named || null,
          { capturedAt: fresh.capturedAt || null,
            freshness: fresh.status, phash });
        if (ticked && phash) {
          rememberProofHash(rec, { h: phash, at: Date.now(),
            msgId: msg.id || null });
          ctx.save();
        }
      }
      if (rejected) {
        const note = await msg.reply({ allowedMentions: { parse: [] },
          content: rejected === 'stale'
            ? 'That photo looks like it was taken a while ago, so it did not tick a quest task. Post a fresh photo of today\'s work.'
            : 'That photo looks like proof you already used, so it did not tick a quest task. Post a new photo of new work.' })
          .catch(() => null);
        if (note) setTimeout(() => note.delete().catch(() => {}), 15_000);
        // One staff log a day per member: spot-check trail
        // without spamming the log on every re-upload.
        const rec = ctx.user(msg.author.id);
        const today = istDateString();
        if (rec.proofRejectLogDay !== today) {
          rec.proofRejectLogDay = today; ctx.save();
          await Promise.resolve(ctx.log?.(msg.guild, 'proof photo rejected',
            `» **Member:** ${msg.author.tag}\n\n» **Reason:** ${rejected === 'stale' ? 'photo EXIF date is over a week old' : 'near-duplicate of an earlier proof photo'}\n\n» **Message:** ${msg.url || msg.id}`, 'mod'))
            .catch(() => {});
        }
      }
    }
    else if (inChan('help') && msg.channel.isThread?.()) {
      const starter = await msg.channel.fetchStarterMessage().catch(() => null);
      // Starter must be fetched and be someone else (not own
      // post, not a bot) — unknown never counts as proof.
      if (starter && !starter.author.bot &&
          helpProofOk({ text: msg.content,
            isOwnPost: starter.author.id === msg.author.id })) {
        // Same helper -> same person counts once a week, and the
        // account asking must not be brand new: alt-pair farming
        // gets much slower (identity itself cannot be proven).
        const rec = ctx.user(msg.author.id);
        const g = ensureGame(rec);
        g.helpProofPairs ??= {};
        const lastPair = g.helpProofPairs[starter.author.id] || 0;
        // Reverse pair too: two alts taking turns helping each
        // other is the same farm in the other direction.
        const reverseLast = ctx.getDb().users?.[starter.author.id]
          ?.game?.helpProofPairs?.[msg.author.id] || 0;
        const starterAge = Date.now() -
          (starter.author.createdTimestamp || 0);
        // Alt gates (audit 25): the asking account is 7+ days
        // old and has been here 3+ days, and the helper joined
        // at least 12 hours ago. A normal new member's quest
        // still works — only this farmable tick waits.
        const helperGate = ageGate(
          { joinedTimestamp: msg.member?.joinedTimestamp },
          { minMemberMs: 12 * 3600e3 }).ok;
        const starterGate = ageGate(
          { joinedTimestamp: starter.member?.joinedTimestamp },
          { minMemberMs: 3 * 86_400_000 }).ok;
        if (Date.now() - lastPair >= 7 * 86_400_000 &&
            Date.now() - reverseLast >= 7 * 86_400_000 &&
            starterAge >= 7 * 86_400_000 && helperGate && starterGate) {
          const done = await finishQuest(msg, ctx, 'help-reply',
            `msg:${msg.id}`);
          if (done) { g.helpProofPairs[starter.author.id] = Date.now(); ctx.save(); }
        }
      }
    }
    // Separate check: a progress photo that is also a reply can
    // complete both its photo task and the reply task.
    if (inChan('progress') && msg.reference?.messageId) {
      const replied = await msg.channel.messages.fetch(msg.reference.messageId).catch(() => null);
      if (replied && !replied.author.bot &&
          replyProofOk({ repliedAuthorId: replied.author.id, userId: msg.author.id,
            text: msg.content }))
        await finishQuest(msg, ctx, 'progress-reply', `msg:${msg.id}`);
    }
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
          await guildPayload(ctx, db, guild));
        else await interaction.followUp(cardPayload(ctx, { flags: 64,
          title: 'guild',
          desc: 'You are not in a guild. Create one with `/guild create`, or join one with `/guild join`.' }));
      }
      return true;
    }
    const inviteBtn = /^guildinvite:(join|decline):(.+)$/.exec(id);
    if (inviteBtn) {
      const db = ctx.getDb(), rec = ctx.user(interaction.user.id);
      ensureGame(rec);
      const invite = db.guildInvites?.[inviteBtn[2]];
      const say = async (desc) => {
        await interaction.reply(cardPayload(ctx,
          { flags: 64, title: 'guild invite', desc }));
        return true;
      };
      const st = guildInviteState(db, invite, interaction.user.id, rec);
      const guildName = st.guild?.name || invite?.guildName || 'that guild';
      if (inviteBtn[1] === 'decline') {
        if (st.reason === 'invite-not-found')
          return say('This invite is no longer valid. Ask for a new invite with `/guild invite`.');
        if (st.reason === 'not-invitee')
          return say(`This invite is for <@${invite.inviteeId}>, so only they can reply to it.`);
        if (st.reason === 'invite-accepted' ||
            st.reason === 'already-in-that')
          return say(`You already joined **${guildName}**, so this invite is done.`);
        if (st.reason === 'invite-declined')
          return say(`You already declined the invite to **${guildName}**.`);
        if (st.reason === 'invite-expired') {
          invite.status = 'expired'; ctx.save();
          return say('This invite has expired. Ask for a new invite with `/guild invite`.');
        }
        invite.status = 'declined'; ctx.save();
        return say(`You declined the invite to **${guildName}**.`);
      }
      if (!st.ok) {
        if (st.reason === 'invite-expired' && invite) {
          invite.status = 'expired'; ctx.save();
        }
        return say({
          'invite-not-found': 'This invite is no longer valid. Ask for a new invite with `/guild invite`.',
          'not-invitee': `This invite is for <@${invite?.inviteeId}>, so only they can join with it. Join a guild yourself with \`/guild join\`.`,
          'invite-accepted': `You already accepted this invite and joined **${guildName}**.`,
          'already-in-that': `You are already in **${guildName}**, so you can't join it again.`,
          'invite-declined': `You declined this invite to **${guildName}**. Ask for a new invite if you changed your mind.`,
          'invite-expired': 'This invite has expired. Ask for a new invite with `/guild invite`.',
          'guild-gone': `**${guildName}** no longer exists, so this invite can't be used.`,
          'already-in-other': `You are already in **${st.current}**, so you can't join **${guildName}**. Leave **${st.current}** first with \`/guild leave\`, then use this invite.`,
        }[st.reason] || 'This invite could not be used.');
      }
      const r = joinGuild(db, interaction.user.id, st.guild.name, rec);
      if (!r.ok) {
        ctx.save();
        return say(r.reason === 'full'
          ? `**${guildName}** is full (${GUILD_MAX} members). You are **#${r.position} on the waitlist** — you join automatically when a seat opens.`
          : 'This invite could not be used. Try `/guild join` instead.');
      }
      invite.status = 'accepted'; ctx.save();
      await finishQuest({ author: interaction.user,
        member: interaction.member, guild: interaction.guild,
        createdAt: new Date() }, ctx, 'guild',
        `guild-join:${istDateString()}`).catch(() => {});
      return say(`You joined **${guildName}**. See your guild with \`/guild info\`.`);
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
      const rec = ctx.user(interaction.user.id);
      const owned = ownedPerks(rec).some(x => x.id === perk.id);
      if (perk.repeatable) {
        const r = buyPerk(rec, perk.id, 'star');
        if (!r.ok) {
          await interaction.reply(cardPayload(ctx, { flags: 64,
            title: 'coin shop',
            desc: `Not enough coins. A prestige star costs **${r.price}**, you have **${r.balance}**.` }));
          return true;
        }
        ctx.save();
        const rank = rankForLevel(levelFromXp(rec.xp || 0));
        if (rank === 'SS')
          syncRankRole(interaction.member, ctx).catch(() => {});
        await interaction.reply(cardPayload(ctx, { flags: 64,
          title: 'prestige star',
          desc: `★ You now have **${r.prestige} prestige star${r.prestige === 1 ? '' : 's'}** on your hunter card.${rank === 'SS' ? ` Your rank now shows as **${rankLabel(rank, r.prestige)}**.` : ''}\nCoins left: **${r.balance}**` }));
        return true;
      }
      const nonce = Date.now().toString(36);
      const g = ensureGame(rec);
      g.modalNonce = { ...(g.modalNonce || {}), [perk.id]: nonce };
      ctx.save();
      const modal = new ModalBuilder()
        .setCustomId(`shop:buy:${perk.id}:${nonce}`)
        .setTitle(owned ? `Edit ${perk.name} (free)` : `Purchase ${perk.name}`)
        .addComponents(new ActionRowBuilder().addComponents(
          new TextInputBuilder().setCustomId('value').setLabel(
            perk.id === 'colour' ? 'Colour hex, like #7c5cff'
            : perk.id === 'ring' ? 'Ring colour hex, like #7c5cff'
            : perk.id === 'photo' ? 'Photo link (https image, square best)'
            : perk.id === 'bio' ? 'Your card bio' : 'Your card title')
            .setStyle(perk.id === 'bio' ? TextInputStyle.Paragraph : TextInputStyle.Short)
            .setRequired(true)
            // Reopen with the current value (audit 100): if a
            // window expires, reopening never starts from blank.
            .setValue(perkValueText(rec, perk.id)
              .slice(0, perk.id === 'photo' ? 500 : perk.id === 'bio' ? 50 : 40))
            .setMaxLength(perk.id === 'photo' ? 500 : perk.id === 'bio' ? 50 : 40)));
      await interaction.showModal(modal);
      return true;
    }
    // Quest options buttons: quest:today:<owner>,
    // quest:start:<owner>, quest:options:<owner>,
    // quest:goal:<goal>:<owner>. Owner-less buttons from old
    // cards are dead: they open nothing and change nothing.
    const questBtn = /^quest:(today|options|goal|start)(?::([a-z]+))?(?::([^:]+))?$/
      .exec(id);
    if (!questBtn || (questBtn[1] === 'goal') !== !!questBtn[2])
      return false;
    const [, action, goal, ownerId] = questBtn;
    if (action === 'goal' && !GOALS.includes(goal)) return false;
    if (!ownerId) {
      await interaction.reply(cardPayload(ctx, { flags: 64,
        title: 'quest options',
        desc: 'This is an old quest card. Run `/quest-list` for your current options.' }));
      return true;
    }
    if (ownerId && ownerId !== interaction.user.id) {
      await interaction.reply(cardPayload(ctx, { flags: 64,
        title: 'quest options',
        desc: `This quest card belongs to <@${ownerId}>. Tap below for your own options.`,
        components: ctx.buttons([actionButton(
          `quest:options:${interaction.user.id}`,
          'Open my quest options', 'Primary')]) }));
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
    const nonce = id.split(':')[3];
    // Photo check can take seconds: acknowledge first (101).
    let deferred = false;
    if (interaction.deferReply) {
      deferred = true;
      await interaction.deferReply({ flags: 64 }).catch(() => {});
    }
    const respond = (payload) => deferred
      ? interaction.editReply(payload) : interaction.reply(payload);
    if (nonce && rec.game?.modalNonce?.[perkId] &&
        rec.game.modalNonce[perkId] !== nonce) {
      await respond(cardPayload(ctx, { flags: 64,
        title: 'coin shop',
        desc: 'This edit window expired or a newer one replaced it, so nothing was changed or charged. Reopen it below — it starts from your current value.',
        components: ctx.buttons ? ctx.buttons([actionButton(
          `shop:buy:${perkId}:${interaction.user.id}`,
          'Reopen edit window', 'Primary')]) : [] }));
      return true;
    }
    const value = interaction.fields.getTextInputValue('value');
    let photoBuf = null;
    if (perkId === 'photo') {
      photoBuf = await fetchCardPhoto(value);
      if (!photoBuf || isGif(photoBuf)) {
        await respond(cardPayload(ctx, { flags: 64,
          title: 'coin shop',
          desc: photoBuf
            ? 'GIF photos are not supported on the card — use a PNG or JPG image link. Nothing was charged.'
            : 'That photo link did not load as an image, so nothing was charged. Use a direct https image link.' }));
        return true;
      }
    }
    const r = buyPerk(rec, perkId, value);
    if (r.ok && perkId === 'photo' && photoBuf)
      rec.game.card.photoHash = photoHash(photoBuf);
    if (!r.ok) {
      await respond(cardPayload(ctx, { flags: 64,
        title: 'coin shop', desc: r.reason === 'not-enough'
          ? `Not enough coins. This costs **${r.price}**, you have **${r.balance}**.\nEarn coins: quest +20, bump +10, vote +15.`
          : r.reason === 'too-long' ? `That is too long — keep it under **${r.limit}** characters. Nothing was charged.`
          : r.reason === 'photo-link-expires' ? 'Discord photo links expire in about a day, so your card photo would break. Use a permanent https image link. Nothing was charged.'
          : 'That value does not work. Bio/title: short text. Colour/ring: hex like #7c5cff. Photo: https image link.' }));
      return true;
    }
    ctx.save();
    await respond(cardPayload(ctx, { flags: 64,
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
      if (interaction.deferReply)
        await interaction.deferReply({ flags: 64 }).catch(() => {});
      const payload = await questPayload(interaction.user, nextQuest(quests),
        { done: quests[0].done,
          prestige: Number(existing.game?.card?.prestige) || 0 });
      const out = { ...payload,
        content: `<@${interaction.user.id}> · Quest test preview — ` +
          'no XP, coins or quest progress changed.' };
      if (interaction.deferReply) return interaction.editReply(out);
      return interaction.reply({ ...out, flags: 64 });
    }
    const rec = ctx.user(interaction.user.id);
    const g = ensureGame(rec);
    const today = istDateString();
    // Defer first (audit 101): avatar/photo fetches and card
    // renders must never eat Discord's 3-second reply window
    // and look like a failed command.
    let deferred = false;
    const defer = async () => {
      if (interaction.deferReply && !deferred) {
        deferred = true;
        await interaction.deferReply().catch(() => {});
      }
    };
    const respond = (payload) => deferred
      ? interaction.editReply(payload) : interaction.reply(payload);
    await defer();
    const reply = (title, desc, opts = {}) => respond(
      cardPayload(ctx, { title, desc, ...opts }));
    const sub = interaction.options.getSubcommand?.(false) || null; // /quest has no subcommand

    if (interaction.commandName === 'quest-list') {
      const payload = await optionsPayload(ctx, interaction.user, rec, today);
      ctx.save();
      return respond(payload);
    }
    if (interaction.commandName === 'quest') {
      // First time (no goals yet): multi-pick options, then Start
      // quest edits the message into today's quest card. After
      // setup, /quest is today's list; changing goals is
      // /quest-list (applies from tomorrow).
      if (!activeGoals(rec).length) {
        const payload = await optionsPayload(ctx, interaction.user, rec, today);
        ctx.save();
        return respond(payload);
      }
      const quests = todaysQuests(rec, interaction.user.id, today);
      ctx.save();
      return respond(await questPayload(interaction.user,
        nextQuest(quests), { done: quests[0].done,
          prestige: Number(rec.game?.card?.prestige) || 0 }));
    }

    if (interaction.commandName === 'coins') {
      if (sub === 'shop') return respond(await shopPayload(ctx, g.coins, 0,
          { ownerId: interaction.user.id, owned: ownedPerks(rec).map(x => x.id) }));
      if (sub === 'buy') {
        const perkId = interaction.options.getString('perk', true);
        const value = interaction.options.getString('value', false) || 'star';
        let photoBuf = null;
        if (perkId === 'photo') {
          photoBuf = await fetchCardPhoto(value);
          if (!photoBuf || isGif(photoBuf))
            return reply('coin shop', photoBuf
              ? 'GIF photos are not supported on the card — use a PNG or JPG image link. Nothing was charged.'
              : 'That photo link did not load as an image, so nothing was charged. Use a direct https image link.');
        }
        const r = buyPerk(rec, perkId, value);
        if (r.ok && perkId === 'photo' && photoBuf)
          rec.game.card.photoHash = photoHash(photoBuf);
        if (!r.ok) return reply('coin shop',
          r.reason === 'not-enough' ? `Not enough coins. This costs **${r.price}**, you have **${r.balance}**.\nEarn coins: quest +20, bump +10, vote +15.`
            : r.reason === 'too-long' ? `That is too long — keep it under **${r.limit}** characters. Nothing was charged.`
            : r.reason === 'photo-link-expires' ? 'Discord photo links expire in about a day, so your card photo would break. Use a permanent https image link. Nothing was charged.'
            : 'That value does not work. Bio/title: short text. Colour/ring: hex like #7c5cff. Photo: https image link.');
        ctx.save();
        return reply(r.alreadyOwned ? 'perk updated' : 'perk added',
          `**${r.perk.name}** is on your hunter card now.${r.alreadyOwned ? ' Editing is free — no coins charged.' : ''}\nCoins left: **${r.balance}**\nSee it: \`/profile show\` · Change it any time: \`/profile edit\``);
      }
      const earnedToday = (g.quests || [])
        .filter(q => q.date === today && Array.isArray(q.items))
        .reduce((a, q) => a + q.items.reduce(
          (b, i) => b + (i.paidCoins || 0), 0), 0);
      return respond({ allowedMentions: { parse: [] },
        embeds: [ctx.embed('', '', { author: false,
          image: 'attachment://coins.png', color: PANEL_COLORS.coins })],
        files: [{ attachment: coinsCardPng({
          username: interaction.user.username,
          coins: g.coins, earnedToday }),
          name: 'coins.png' }] });
    }

    // guild
    if (sub === 'create' || sub === 'join') {
      const name = interaction.options.getString('name', true);
      // One guild at a time (da, 2026-12-30): already in a guild
      // means create/join is blocked with a clear message.
      const r = sub === 'create'
        ? createGuild(db, interaction.user.id, name, rec)
        : joinGuild(db, interaction.user.id, name, rec);
      if (!r.ok) {
        ctx.save();
        return reply('guild',
          r.reason === 'full'
            ? `**${r.guild.name}** is full (${GUILD_MAX} members). You are **#${r.position} on the waitlist** — you join automatically when a seat opens.`
            : r.reason === 'already-in-that'
              ? `You are already in **${r.current}**, so you can't join it again.`
              : r.reason === 'already-in-other'
                ? sub === 'create'
                  ? `You are already in **${r.current}**, so you can't create another guild. Leave **${r.current}** first with \`/guild leave\`.`
                  : `You are already in **${r.current}**, so you can't join another guild. Leave **${r.current}** first with \`/guild leave\`, then join.`
                : { 'name-taken': 'That guild name is taken, or too similar to an existing guild. Pick another name.',
                  'bad-name': 'Guild name: 2-24 letters, numbers, space or dash.',
                  'not-found': `No guild named **${name}**. Check the name, or create your own with \`/guild create\`.`,
                  }[r.reason] || 'Something went wrong.');
      }
      ctx.save();
      // Guild quest proof: joining a guild with people, or
      // inviting someone, counts. Creating a solo guild alone
      // does not — the task says build it with someone, and
      // create+leave farming must not tick it.
      if (sub === 'join' && r.guild.members.length >= 2)
        await finishQuest({ author: interaction.user,
          member: interaction.member, guild: interaction.guild,
          createdAt: new Date() }, ctx, 'guild',
          `guild-join:${today}`).catch(() => {});
      const payload = await guildPayload(ctx, db, r.guild, 0);
      if (sub === 'create')
        payload.content = 'Guild created. Invite a friend with `/guild invite` — a guild quest task counts when someone joins or you invite them.';
      else
        payload.content = `You joined **${r.guild.name}**.`;
      return respond(payload);
    }
    if (sub === 'leave') {
      const r = leaveGuild(db, interaction.user.id, rec); ctx.save();
      return reply('guild', r.ok ? `You left **${r.name}**. You can now join or create another guild.`
        : emptyState('You are not in a guild, so there is nothing to leave.',
            '`/guild create name:<name>` or `/guild join name:<name>`'));
    }
    if (sub === 'rename') {
      const name = interaction.options.getString('name', true);
      const r = renameGuild(db, interaction.user.id, name, rec);
      ctx.save();
      return reply('guild', r.ok ? `Guild renamed to **${r.guild.name}**.`
        : { 'leader-only': `Only the leader of **${r.guildName}** can rename it. You are a member, not the leader.`,
            'not-in-guild': 'You are not in a guild, so you have no guild to rename. Create one with `/guild create`.',
            'name-taken': 'That name is taken, or too similar to an existing guild.',
            'bad-name': 'Guild name: 2-24 letters, numbers, space or dash.',
            }[r.reason] || 'Something went wrong.');
    }
    if (sub === 'delete') {
      const r = deleteGuild(db, interaction.user.id, rec);
      ctx.save();
      return reply('guild', r.ok
        ? `Guild **${r.name}** deleted. Members are free to join or create another guild.`
        : r.reason === 'leader-only'
          ? `Only the leader of **${r.guildName}** can delete it. You can leave it yourself with \`/guild leave\`.`
          : 'You are not in a guild, so you have no guild to delete.');
    }
    if (sub === 'kick' || sub === 'transfer') {
      const target = interaction.options.getUser('user', true);
      const r = sub === 'kick'
        ? kickGuildMember(db, interaction.user.id, target.id, rec)
        : transferGuild(db, interaction.user.id, target.id, rec);
      ctx.save();
      return reply('guild', r.ok
        ? sub === 'kick'
          ? `**${target.username}** was removed from **${r.guild.name}**.`
          : `**${target.username}** is now the leader of **${r.guild.name}**.`
        : { 'leader-only': sub === 'kick'
              ? `Only the leader of **${r.guildName}** can kick members.`
              : `Only the leader of **${r.guildName}** can transfer leadership.`,
            'not-in-guild': sub === 'kick'
              ? 'You are not in a guild, so you have no members to kick.'
              : 'You are not in a guild, so you have no leadership to transfer.',
            'not-member': sub === 'kick'
              ? `**${target.username}** is not in **${r.guild?.name}**, so you can't kick them.`
              : `**${target.username}** is not in **${r.guild?.name}**, so they can't become its leader. They must join first.`,
            'cannot-kick-self': 'You cannot kick yourself. Use `/guild leave` to leave, or `/guild delete` to delete the guild.',
            'cannot-transfer-self': `You are already the leader of **${r.guild?.name}**.`,
            }[r.reason] || 'Something went wrong.');
    }
    if (sub === 'top') {
      // Top-guilds panel, rows 1-5 (da, 2026-12-30).
      const rows = guildLeaderboard(db).slice(0, 5)
        .map(r => ({ name: r.guild.name, xp: r.xp }));
      if (!rows.length) return reply('guild',
        'No guilds yet. Create the first one with `/guild create`.');
      return respond({
        allowedMentions: { parse: [] },
        embeds: [new EmbedBuilder().setColor(PANEL_COLORS.topGuilds)
          .setImage('attachment://top-guilds.png')
          .setFooter({ text: 'Guild XP counts what members earn while in the guild.' })],
        files: [{ attachment: await withRenderSlot(async () =>
            topGuildsCardPng({ rows })), name: 'top-guilds.png' }],
      });
    }
    if (sub === 'invite') {
      const target = interaction.options.getUser('user', true);
      const guild = g.guild && db.guilds?.[g.guild];
      if (!guild) return reply('guild invite',
        'You are not in a guild, so you can\'t invite anyone yet. Create one with `/guild create`, or join one with `/guild join`.');
      if (target.id === interaction.user.id)
        return reply('guild invite',
          `You are already in **${guild.name}** — you can't invite yourself.`);
      if (target.bot)
        return reply('guild invite',
          'Bots can\'t join guilds. Invite a real member instead.');
      const block = guildInviteBlock(db, guild, target.id);
      if (block) return reply('guild invite',
        block.reason === 'already-in-that'
          ? `**${target.username}** is already in **${guild.name}**, so they don't need an invite.`
          : block.reason === 'already-in-other'
            ? `**${target.username}** is already in **${block.current}**, so they can't join **${guild.name}**. They would have to leave **${block.current}** first.`
            : `**${guild.name}** is full (${GUILD_MAX} members), so you can't invite anyone right now.`);
      // One invite ping per person per day: no invite spam.
      g.inviteAt ??= {};
      if (Date.now() - (g.inviteAt[target.id] || 0) < 86_400_000)
        return reply('guild invite', `You already invited **${target.username}** today. Give them time to reply.`);
      // Invites show ONLY in ﹒guild (da, 2026-12-30) — never in
      // quest/ranks. Missing channel = error reply, no fallback.
      const ch = ctx.channelOf(interaction.guild, 'guild');
      if (!ch?.isTextBased())
        return reply('guild invite', 'The guild channel is missing, so the invite was not sent. Tell staff.');
      const leaderUser = ctx.client.users.cache.get(guild.leader)
        || await ctx.client.users.fetch(guild.leader).catch(() => null);
      const card = await withRenderSlot(async () => guildInviteCardPng({
        guildName: guild.name,
        leaderName: leaderUser?.username || 'member',
        members: guild.members.length,
        level: levelFromXp(guildXp(db, guild)) }));
      // Invite record backs the Join/Decline buttons: expired,
      // accepted and declined invites answer clearly (da).
      db.guildInvites ??= {};
      for (const [id, inv] of Object.entries(db.guildInvites))
        if (Date.now() - (inv.createdAt || 0) > 30 * 86_400_000)
          delete db.guildInvites[id];
      const inviteId = `${Date.now().toString(36)}${Math.random()
        .toString(36).slice(2, 8)}`;
      db.guildInvites[inviteId] = { guildKey: g.guild,
        guildName: guild.name, inviterId: interaction.user.id,
        inviteeId: target.id, createdAt: Date.now(),
        status: 'pending' };
      const sent = await ch.send({
        allowedMentions: { parse: [], users: [target.id] },
        content: `<@${target.id}>`,
        embeds: [new EmbedBuilder().setColor(PANEL_COLORS.guildInvite)
          .setImage('attachment://guild-invite.png')],
        files: [{ attachment: card, name: 'guild-invite.png' }],
        components: ctx.buttons([
          actionButton(`guildinvite:join:${inviteId}`,
            'Join guild', 'Primary'),
          actionButton(`guildinvite:decline:${inviteId}`,
            'Decline', 'Secondary')]) })
        .then(() => true).catch(() => false);
      if (!sent) {
        delete db.guildInvites[inviteId]; ctx.save();
        return reply('guild invite', 'The invite could not be sent. Try again in a bit.');
      }
      g.inviteAt[target.id] = Date.now(); ctx.save();
      await finishQuest({ author: interaction.user,
        member: interaction.member, guild: interaction.guild,
        createdAt: new Date() }, ctx, 'guild',
        `guild-invite:${today}:${target.id}`).catch(() => {});
      return reply('guild invite sent', `Invite sent to **${target.username}** for guild **${guild.name}**. They can tap Join guild in the guild channel.`);
    }
    if (sub === 'members') {
      const guild = g.guild && db.guilds?.[g.guild];
      if (!guild) return reply('guild members',
        'You are not in a guild, so there is no member list to show. Create one with `/guild create`, or join one with `/guild join`.');
      const rows = [];
      for (const id of guild.members.slice(0, GUILD_MAX)) {
        const user = ctx.client.users.cache.get(id)
          || await ctx.client.users.fetch(id).catch(() => null);
        const level = levelFromXp(db.users?.[id]?.xp || 0);
        rows.push({ name: user?.username || 'member',
          leader: id === guild.leader,
          rank: rankForLevel(level), level });
      }
      return respond({
        allowedMentions: { parse: [] },
        embeds: [new EmbedBuilder()
          .setColor(PANEL_COLORS.guildMembers)
          .setImage('attachment://guild-members.png')
          .setFooter({ text: `${guild.members.length}/${GUILD_MAX} members` })],
        files: [{ attachment: await withRenderSlot(async () =>
            guildMembersCardPng({ name: guild.name, rows })),
          name: 'guild-members.png' }],
      });
    }
    // info
    const guild = g.guild && db.guilds?.[g.guild];
    if (!guild) return reply('guild',
      emptyState('You are not in a guild yet.',
        '`/guild create name:<name>` for your own group, or `/guild join name:<name>` to join a friend\'s.'));
    return respond(await guildPayload(ctx, db, guild, 0));
  },
};
