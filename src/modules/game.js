import { Events, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  StringSelectMenuBuilder, EmbedBuilder } from 'discord.js';
import { EMBED_COLOR } from '../lib/ui.js';
import { createHash } from 'node:crypto';
import { graceDateFor, tzDateString, tzHour,
  userTimezone, isKnownTimezone } from '../lib/social.js';
import { proofFreshness, perceptualHash, nearDuplicateProof,
  rememberProofHash } from '../lib/proofPhoto.js';
import { ageGate } from '../lib/anticheat.js';
import { withRenderSlot } from '../lib/renderQueue.js';
import { hasProgressPhoto } from '../lib/streak.js';
import { RANKS, rankForXp, nicknameWithRank, GOALS,
  goalLabel, MAX_LOCKED_GOALS, ensureGame, ensureQuests, completeQuest,
  revokeQuestItem, applyPenalty, helpProofOk, replyProofOk, focusProofOk,
  activeGoals, lockedGoals, lockGoals, cleanGoals, goalsForRoleName,
  refundGracePenalty } from '../lib/game.js';
import { questCardPng } from '../lib/playerCard.js';
import { announceRankUp } from './ranks.js';
import { logger } from '../lib/logger.js';
import { cardPayload } from '../lib/cardReply.js';
import { syncRankRoleFor } from '../lib/autorole.js';
import { getBootCache, isFresh, newerSnowflake } from '../lib/bootCache.js';

// Guided game (simplified 2026-12-31, da): daily quest from the
// member's LOCKED onboarding goals, proof, XP, ranks. No coins,
// shop, perks, prestige, guilds or goal picker. Goals change only
// through staff /quest-change, which also syncs the goal roles.
const focusSince = new Map(); // userId -> joined focus voice at (ms)

// Exactly one rank role matching XP + "[E Rank]" nickname.
// Shared with boot/catch-up (lib/autorole.js) so the role can
// never drift from the nickname between XP events.
export async function syncRankRole(member, ctx) {
  if (!member) return null;
  const res = await syncRankRoleFor(member,
    ctx.getDb().users[member.id]?.xp || 0);
  return res.added;
}

// --- Onboarding goals -------------------------------------------------
// Runtime-discovered: guild.fetchOnboarding() (discord.js v14)
// returns prompts -> options -> roles (Collection keyed by role
// id). Each onboarding-granted role is mapped to goals by
// role-name keywords/synonyms (option title as fallback when the
// role name says nothing). Cached per guild; unmapped onboarding
// roles are logged once so staff can rename them to match.
const ONBOARDING_TTL_MS = 15 * 60_000;
const onboardingCache = new Map(); // guildId -> {at, map, promise}
const loggedUnmapped = new Set();

async function buildGoalRoleMap(guild) {
  const roleGoals = new Map(); // roleId -> [goals]
  const unmapped = [];
  let source = 'fallback';
  try {
    const onboarding = await guild.fetchOnboarding();
    source = 'onboarding';
    for (const prompt of onboarding.prompts.values())
      for (const option of prompt.options.values())
        for (const roleId of option.roles.keys()) {
          if (roleGoals.has(roleId)) continue;
          const role = guild.roles.cache.get(roleId);
          const goals = goalsForRoleName(role?.name).length
            ? goalsForRoleName(role?.name)
            : goalsForRoleName(option.title);
          if (goals.length) roleGoals.set(roleId, goals);
          else unmapped.push(role?.name || roleId);
        }
  } catch (e) {
    logger.warn('onboarding', `fetchOnboarding failed, using role-name fallback: ${e.message}`);
  }
  if (source === 'fallback' || !roleGoals.size) {
    // Fallback: roles named after goals, anywhere in the guild.
    for (const role of guild.roles.cache.values()) {
      if (roleGoals.has(role.id)) continue;
      const goals = goalsForRoleName(role.name);
      if (goals.length) roleGoals.set(role.id, goals);
    }
  } else {
    // Onboarding worked: only add an exact goal-named role for a
    // goal onboarding does not cover, so staff sync has a role to
    // give. Broad synonym scanning of every role stays off here.
    const covered = new Set([...roleGoals.values()].flat());
    for (const role of guild.roles.cache.values()) {
      if (roleGoals.has(role.id)) continue;
      const name = String(role.name || '').toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ').trim();
      if (GOALS.includes(name) && !covered.has(name))
        roleGoals.set(role.id, [name]);
    }
  }
  for (const name of unmapped)
    if (!loggedUnmapped.has(`${guild.id}:${name}`)) {
      loggedUnmapped.add(`${guild.id}:${name}`);
      logger.info('onboarding',
        `onboarding role "${name}" does not map to a quest goal — rename it after a goal (study, workout, coding…) if it should set one`);
    }
  // Primary role per goal: the role staff sync adds. Prefer a
  // role named exactly after the goal, else the first mapped.
  const primaryRole = new Map(); // goal -> roleId
  for (const goal of GOALS) {
    const ids = [...roleGoals.entries()]
      .filter(([, goals]) => goals.includes(goal)).map(([id]) => id);
    if (!ids.length) continue;
    primaryRole.set(goal, ids.find(id =>
      String(guild.roles.cache.get(id)?.name || '').toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ').trim() === goal) || ids[0]);
  }
  return { roleGoals, primaryRole, source };
}

export async function goalRoleMap(guild) {
  const hit = onboardingCache.get(guild.id);
  if (hit?.map && Date.now() - hit.at < ONBOARDING_TTL_MS) return hit.map;
  if (hit?.promise) return hit.promise;
  const promise = buildGoalRoleMap(guild)
    .then(map => {
      onboardingCache.set(guild.id, { at: Date.now(), map });
      return map;
    })
    .catch(() => {
      const map = { roleGoals: new Map(), primaryRole: new Map(),
        source: 'fallback' };
      onboardingCache.set(guild.id,
        { at: Date.now() - ONBOARDING_TTL_MS + 60_000, map });
      return map;
    });
  onboardingCache.set(guild.id, { at: hit?.at || 0, map: hit?.map, promise });
  return promise;
}

const memberGoalRoleIds = (member, map) =>
  [...member.roles.cache.keys()].filter(id => map.roleGoals.has(id));
const goalsOfRoles = (roleIds, map) =>
  cleanGoals(roleIds.flatMap(id => map.roleGoals.get(id) || []));

// Resolve + lock a member's goals. Order (da, 2026-12-31):
// existing lock -> onboarding goal roles -> previously selected
// DB goals. Returns the locked set, or null when the member has
// no goals anywhere (staff must set them with /quest-change).
export async function resolveMemberGoals(member, ctx, rec) {
  const locked = lockedGoals(rec);
  if (locked.length) return locked;
  if (member && !member.user?.bot) {
    const map = await goalRoleMap(member.guild);
    const fromRoles = goalsOfRoles(memberGoalRoleIds(member, map), map);
    if (fromRoles.length) {
      const goals = lockGoals(rec, fromRoles);
      ctx.save();
      return goals;
    }
  }
  const fromDb = activeGoals(rec);
  if (fromDb.length) {
    const goals = lockGoals(rec, fromDb);
    ctx.save();
    return goals;
  }
  return null;
}

// Role sync toward a locked goal set: remove goal roles that
// point only at goals outside the set, add the primary role for
// each locked goal the member does not already cover. A locked
// goal with no mapped role stays DB-only (reported to staff).
const roleSyncInFlight = new Set();
async function syncGoalRoles(member, goals, map, reason) {
  const held = memberGoalRoleIds(member, map);
  const extra = held.filter(id =>
    !map.roleGoals.get(id).some(g => goals.includes(g)));
  const covered = new Set(goalsOfRoles(
    held.filter(id => !extra.includes(id)), map));
  const missing = goals
    .filter(g => !covered.has(g) && map.primaryRole.has(g))
    .map(g => map.primaryRole.get(g));
  const noRole = goals.filter(g => !map.primaryRole.has(g));
  roleSyncInFlight.add(member.id);
  try {
    if (extra.length) await member.roles.remove(extra, reason);
    if (missing.length) await member.roles.add(missing, reason);
  } finally { roleSyncInFlight.delete(member.id); }
  return { removed: extra, added: missing, noRole };
}

// Today's one quest list (penalty for a fully missed day first).
function todaysQuests(rec, userId, today, opts = {}) {
  applyPenalty(rec, today);
  // A quest first opened at 8 PM in the member's own timezone
  // or later is a grace day: joining late must not risk the
  // -20 XP penalty that night.
  const tz = userTimezone(rec);
  const grace = today === tzDateString(new Date(), tz) &&
    tzHour(new Date(), tz) >= 20;
  return ensureQuests(rec, userId, today, { ...opts, grace });
}
const nextQuest = (quests) => quests[0];

// Quest message (da design): first line is only the @mention, then
// the quest panel card. ping=true for channel posts; interaction
// replies show the mention without pinging the player themselves.
async function questPayload(user, q, { done = false, note = '',
  ping = false, edit = false, guild = null, ctx = null } = {}) {
  return withRenderSlot(async () => {
  // Clickable blue channel mentions in task text (da final).
  const mentionify = (line) => !ctx?.chanMention ? line
    : line.replace(/﹒(progress|help|focus|quest|cmds|chat|advice|resources|partner|bump|ranks|intro|news|entrance|lounge)\b/g,
        (_, key) => ctx.chanMention(guild, key));
  return {
    content: `<@${user.id}>`,
    allowedMentions: ping ? { parse: [], users: [user.id] } : { parse: [] },
    ...(edit ? { attachments: [] } : {}),
    embeds: [new EmbedBuilder().setColor(EMBED_COLOR)
      .setImage('attachment://quest-card.png')
      // Card is photo-only (da final): every detail — tasks,
      // reward, done note — rides here in the embed.
      // da final format: numbered tasks first, divider, then
      // the +XP line with the plain-words how-it-works note
      // (da, 2026-12-31). No locked-goals line. Done keeps its
      // completion line on top.
      .setDescription((q.lines || []).length
        ? (done ? `Quest complete ✓${note ? ` · ${note}` : ''}\n\n` : '') +
          (q.lines || []).map((l, i) =>
            `${done || q.items?.[i]?.done ? '✓' : `${i + 1}.`} ${mentionify(l)}`)
            .join('\n') +
          (!done ? `\n\n${ctx?.SEP || '━'.repeat(12)}\n\n**+${q.xp} XP** — do each task, then post one proof photo for each photo task in ${ctx?.chanMention ? ctx.chanMention(guild, 'progress') : 'the progress channel'}. If the photo matches the task, it ticks and you get XP. Help and focus tasks tick by themselves. Finish every task for the bonus.`
            : '')
        : null)],
    files: [{ attachment: questCardPng(), name: 'quest-card.png' }],
    ...(edit ? { components: [] } : {}),
  };
  });
}

export async function finishQuest(msg, ctx, proof, proofKey = null, kind = null,
    proofMeta = null, opts = {}) {
  // anyProof (photo verdict only, da 2026-12-31): Brew matched
  // the photo to the member's actual task, so that task ticks
  // whatever its proof type is — a help/focus/reply server task
  // proved by a progress photo must tick too, not only
  // progress-photo tasks. Kind still selects the one item.
  const matches = (i) => !i.done &&
    (opts.anyProof || i.proof === proof) && (!kind || i.kind === kind);
  const when = msg.createdAt || new Date();
  const rec = ctx.user(msg.author.id);
  const today = tzDateString(when, userTimezone(rec));
  // No locked goals = no quest exists. Resolve from onboarding
  // roles first; a proof action before any goals are set must
  // not create and complete a default quest never chosen.
  if (!activeGoals(rec).length &&
      !await resolveMemberGoals(msg.member || null, ctx, rec))
    return false;
  // Midnight grace (audit 96): proof in the first 2 hours after
  // Their midnight counts for yesterday's unfinished list first,
  // before today's quest/penalty runs. If yesterday was already
  // charged the -20, completing an item refunds that day.
  const graceDate = graceDateFor(when, userTimezone(rec));
  const graceQuest = graceDate && (rec.game?.quests || [])
    .find(q => q.date === graceDate && Array.isArray(q.items) &&
      q.items.some(matches));
  const targetDate = graceQuest ? graceDate : today;
  const quests = graceQuest ? [graceQuest]
    : todaysQuests(rec, msg.author.id, today);
  if (!quests[0]?.items?.some(matches))
    return false;
  const rankBefore = rankForXp(rec.xp || 0);
  const r = completeQuest(rec, targetDate,
    opts.anyProof ? null : proof, proofKey, kind);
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
      { oldRank: rankBefore, rank: r.rank })
      .catch(() => null);
  // Each finished task gets a tick reaction on its proof (the
  // share XP already paid); only the finished list posts a card.
  if (msg.react) await msg.react('✅').catch(() => {});
  if (!r.complete) return true;
  const ch = ctx.channelOf(msg.guild, 'quest');
  const note = [`+${r.totalXp ?? r.xp} XP in total`,
    newRank ? `New rank: Rank ${newRank}` : ''].filter(Boolean).join('  ·  ');
  if (ch?.isTextBased())
    await ch.send(await questPayload(msg.author,
      { ...q, xp: r.totalXp ?? r.xp }, { done: true, note, ping: true, guild: msg.guild, ctx }))
      .catch(() => {});
  return true;
}

// Brew photo verdict, match=true (da, 2026-12-31): tick THE task
// Brew matched the photo to, whatever its proof type — kind is
// 'server' for the help/focus/reply task ('help' accepted as an
// alias for the server help task), the goal name for a goal task.
// No kind: today's progress-photo tick first; if that fails and
// exactly ONE open non-progress-photo task remains, tick it; if
// several remain, never guess. One photo ticks at most one task,
// and an already-done task never pays twice (finishQuest only
// ever completes an open item).
export async function finishPhotoVerdict(msg, ctx,
    { kind = null, key = null, proofMeta = null } = {}) {
  const k = typeof kind === 'string' && kind.trim()
    ? kind.trim().toLowerCase() : null;
  if (k === 'help')
    return finishQuest(msg, ctx, 'help-reply', key, 'server', proofMeta);
  if (k)
    return finishQuest(msg, ctx, 'progress-photo', key, k, proofMeta,
      { anyProof: true });
  if (await finishQuest(msg, ctx, 'progress-photo', key, null, proofMeta))
    return true;
  const rec = ctx.user(msg.author.id);
  const today = tzDateString(msg.createdAt || new Date(), userTimezone(rec));
  const quest = (rec.game?.quests || [])
    .find(q => q.date === today && Array.isArray(q.items));
  const open = (quest?.items || [])
    .filter(i => !i.done && i.proof !== 'progress-photo');
  if (open.length !== 1) {
    if (open.length > 1)
      logger.info('photo-check',
        `Photo check passed for ${msg.author.tag}, but more than one task was open, so no task was ticked.`);
    return false;
  }
  return finishQuest(msg, ctx, 'progress-photo', key, open[0].kind,
    proofMeta, { anyProof: true });
}

// Old morning guide embeds (removed 2026-12-30, explained in the
// entrance Guide instead): the bot's own message in #quest whose
// embed starts "**How Desire works**".
export function isOldQuestGuideMessage(m, botId) {
  if (!m || m.author?.id !== botId) return false;
  return (m.embeds || []).some(e =>
    String(e.description || '').trimStart()
      .startsWith('**How Desire works**'));
}

// Delete every old guide embed still sitting in #quest. Saved
// watermark: after one full scan (newest 500), later boots only
// read messages newer than the last one seen — the bot no longer
// posts guides, so older history cannot gain one. Full re-scan
// weekly, on channel change, or on any cache doubt.
export async function cleanupOldQuestGuides(guild, ctx) {
  const ch = ctx.channelOf(guild, 'quest');
  if (!ch?.isTextBased() || !ch.messages?.fetch) return 0;
  const cache = ctx.getDb ? getBootCache(ctx.getDb()) : {};
  const saved = cache.questGuideClean;
  const incremental = saved?.channelId === ch.id &&
    /^\d+$/.test(String(saved?.lastMessageId || '')) &&
    isFresh(saved?.at);
  let deleted = 0, newest = incremental ? saved.lastMessageId : null;
  const clean = async (msgs) => {
    for (const m of msgs) {
      newest = newerSnowflake(newest, m.id);
      if (isOldQuestGuideMessage(m, ctx.client.user.id) &&
          await m.delete().then(() => true).catch(() => false))
        deleted++;
    }
  };
  if (incremental) {
    let after = saved.lastMessageId, ok = true;
    for (let page = 0; page < 5; page++) {
      const hist = await ch.messages.fetch({ limit: 100, after })
        .catch(() => null);
      if (!hist) { ok = false; break; }
      const msgs = [...hist.values()];
      if (!msgs.length) break;
      await clean(msgs);
      after = newest;
      if (msgs.length < 100) break;
    }
    if (ok && newest) {
      cache.questGuideClean = { channelId: ch.id,
        lastMessageId: newest, at: saved.at };
      ctx.save?.();
    }
    return deleted;
  }
  let before, scanned = false;
  for (let page = 0; page < 5; page++) {
    const hist = await ch.messages.fetch(
      { limit: 100, ...(before ? { before } : {}) }).catch(() => null);
    if (!hist) break;
    scanned = true;
    const msgs = [...hist.values()];
    if (!msgs.length) break;
    await clean(msgs);
    before = msgs.at(-1).id;
    if (msgs.length < 100) break;
  }
  if (scanned && newest) {
    cache.questGuideClean = { channelId: ch.id,
      lastMessageId: newest, at: Date.now() };
    ctx.save?.();
  }
  return deleted;
}

const NO_GOALS_TEXT =
  'Your quest goals are not set yet. They come from the roles ' +
  'you picked when you joined — if you skipped that, ask staff ' +
  'to set your goals for you. Once set, goals are locked and ' +
  'only staff can change them.';

// /quest-change picker state lives in the customIds (invoker,
// target, expiry, chosen goals) — no server-side session to lose.
const QUEST_CHANGE_TTL_MS = 5 * 60_000;
const confirmInFlight = new Set();

function questChangeSelectRow(invokerId, targetId, expiry, current) {
  const max = Math.max(MAX_LOCKED_GOALS, current.length);
  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`questchange:select:${invokerId}:${targetId}:${expiry}`)
      .setPlaceholder(`Pick 1–${max} goals`)
      .setMinValues(1).setMaxValues(max)
      .addOptions(GOALS.map(g => ({ label: goalLabel(g), value: g,
        default: current.includes(g) }))));
}
const questChangeConfirmRow = (invokerId, targetId, expiry, goals) =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`questchange:confirm:${invokerId}:${targetId}:${expiry}:${goals.join(',')}`)
      .setLabel('Confirm goals').setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`questchange:cancel:${invokerId}:${targetId}:${expiry}`)
      .setLabel('Cancel').setStyle(ButtonStyle.Secondary));

export default {
  name: 'game',
  commands: ['quest', 'quest-change'],
  register(ctx) {
    // Daily personal quest mentions in #quest: 8 AM in each
    // member's own timezone (da, 2027-01-01), once per their
    // day. Default timezone is IST until they set one with
    // /quest timezone:<choice>.
    const tick = async () => {
      try {
        const guild = ctx.client.guilds.cache.get(ctx.config.guildId);
        if (!guild || !ctx.isEnabled('game')) return;
        const ch = ctx.channelOf(guild, 'quest');
        if (!ch?.isTextBased()) return;
        const db = ctx.getDb();
        const now = new Date();
        for (const [id, rec] of Object.entries(db.users)) {
          try {
            const tz = userTimezone(rec);
            const today = tzDateString(now, tz);
            if (tzHour(now, tz) < 8) continue;
            // One-time carry-over from the old shared IST marker
            // so nobody gets a second ping on upgrade day.
            if (!rec.questPostedDate &&
                db.questPostedFor?.date === today &&
                db.questPostedFor.ids?.includes(id))
              rec.questPostedDate = today;
            if (rec.questPostedDate === today) continue;
            const member = guild.members.cache.get(id) || null;
            if (member?.user.bot) continue;
            if (!await resolveMemberGoals(member, ctx, rec)) continue;
            const quests = todaysQuests(rec, id, today);
            const q = nextQuest(quests);
            if (q.done) { rec.questPostedDate = today; ctx.save(); continue; }
            const user = member?.user
              || ctx.client.users.cache.get(id)
              || await ctx.client.users.fetch(id).catch(() => null)
              || { id, username: 'member' };
            await ch.send(await questPayload(user, q, { ping: true, guild, ctx }));
            rec.questPostedDate = today;
            ctx.save(); // crash after this cannot re-ping them
            if (member) await syncRankRole(member, ctx).catch(() => {});
          } catch (e) {
            logger.error('quest-daily-user', id, e.message);
          }
        }
      } catch (e) { logger.error('quest-daily', e.message); }
    };
    // Proof message deleted -> that task un-ticks; paid XP is
    // taken back (floor 0) and rank/nickname re-sync.
    ctx.client.on(Events.MessageDelete, async (msg) => {
      try {
        if (!msg?.id || msg.guild?.id !== ctx.config.guildId) return;
        const db = ctx.getDb();
        for (const [userId, rec] of Object.entries(db.users || {})) {
          const q = rec.game?.quests?.find(x => Array.isArray(x.items) &&
            x.items.some(i => i.done && i.proofMsgId === msg.id));
          if (!q) continue;
          const item = q.items.find(i => i.done && i.proofMsgId === msg.id);
          revokeQuestItem(rec, q, item);
          ctx.save();
          const member = msg.guild.members.cache.get(userId);
          if (member) await syncRankRole(member, ctx).catch(() => {});
          break;
        }
      } catch (e) { logger.error('proof-delete', e.message); }
    });
    // Join: if onboarding is already complete and goal roles are
    // on, lock them right away. Otherwise the update listener /
    // first /quest locks them once onboarding finishes.
    ctx.client.on(Events.GuildMemberAdd, async (member) => {
      try {
        if (member.guild.id !== ctx.config.guildId || member.user.bot) return;
        if (!(member.flags?.bitfield & 2)) return; // CompletedOnboarding
        const map = await goalRoleMap(member.guild);
        if (!goalsOfRoles(memberGoalRoleIds(member, map), map).length &&
            !activeGoals(ctx.getDb().users?.[member.id] || {}).length)
          return; // nothing to lock; do not create a record
        await resolveMemberGoals(member, ctx, ctx.user(member.id));
      } catch (e) { logger.error('goal-lock-join', e.message); }
    });
    // Member update: nickname rank repair + goal-role lock.
    // Goals are locked (da, 2026-12-31): a member re-picking
    // onboarding answers in Channels & Roles gets reverted to
    // the locked set. Staff /quest-change sets the lock first
    // and syncs roles under roleSyncInFlight, so its own updates
    // are never reverted. No lock yet + onboarding complete +
    // goal roles present = first lock.
    ctx.client.on(Events.GuildMemberUpdate, async (oldM, newM) => {
      try {
        if (newM.guild.id !== ctx.config.guildId || newM.user.bot) return;
        const rolesChanged = oldM.roles.cache.size !== newM.roles.cache.size ||
          [...newM.roles.cache.keys()].some(id => !oldM.roles.cache.has(id));
        if (rolesChanged && !roleSyncInFlight.has(newM.id)) {
          const rec = ctx.getDb().users?.[newM.id];
          const locked = rec ? lockedGoals(rec) : [];
          if (locked.length) {
            const map = await goalRoleMap(newM.guild);
            const held = memberGoalRoleIds(newM, map);
            const extra = held.filter(id =>
              !map.roleGoals.get(id).some(g => locked.includes(g)));
            const covered = new Set(goalsOfRoles(
              held.filter(id => !extra.includes(id)), map));
            const missing = locked.some(g =>
              !covered.has(g) && map.primaryRole.has(g));
            if (extra.length || missing)
              await syncGoalRoles(newM, locked, map,
                'quest goals are locked — staff change only')
                .catch(e => logger.error('goal-revert', newM.id, e.message));
          } else if (rec && (newM.flags?.bitfield & 2)) {
            await resolveMemberGoals(newM, ctx, rec);
          }
        }
        if (oldM.nickname !== newM.nickname) {
          if (newM.nickname !== nicknameWithRank(newM.displayName,
              rankForXp(ctx.getDb().users[newM.id]?.xp || 0)))
            await syncRankRole(newM, ctx);
        }
      } catch {}
    });
    ctx.client.once(Events.ClientReady, () => {
      setTimeout(async () => {
        const guild = ctx.client.guilds.cache.get(ctx.config.guildId);
        if (guild && ctx.isEnabled('game'))
          await cleanupOldQuestGuides(guild, ctx)
            .catch(e => logger.error('quest-guide-cleanup', e.message));
      }, 10_000);
      setTimeout(tick, 15_000); setInterval(tick, 600e3).unref?.();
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
      const kinds = GOALS;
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
          const rec2 = ctx.user(msg.author.id);
          const goals = await resolveMemberGoals(msg.member || null, ctx, rec2);
          if (goals && !db.photoQueue.some(q => q.msgId === msg.id)) {
            const quest = todaysQuests(rec2, msg.author.id,
              tzDateString(new Date(), userTimezone(rec2)))[0];
            db.photoQueue.push({ id: msg.id, msgId: msg.id,
              userId: msg.author.id, tag: msg.author.tag,
              channelId: msg.channel.id, url: att.url,
              tasks: (quest?.items || [])
                .map((i, index) => ({ i, index }))
                .filter(({ i }) => !i.done)
                .map(({ i, index }) => ({ kind: i.kind, proof: i.proof,
                  index, text: i.text || i.title || '' })),
              key, named: named || null, at: Date.now(),
              proofMeta: { capturedAt: fresh.capturedAt || null,
                freshness: fresh.status, phash } });
            ctx.save();
            logger.info('photo-check',
              `Photo check started for ${msg.author.tag}.`);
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
        const today = tzDateString(new Date(), userTimezone(rec));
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
    // Stale cards from the removed systems: answer clearly,
    // change nothing.
    if (/^(shop|guild|guildinvite):/.test(id) ||
        /^quest:(today|options|goal|start)(:|$)/.test(id)) {
      await interaction.reply(cardPayload(ctx, { flags: 64,
        title: 'quest',
        desc: 'This is an old card and that system is gone. Run `/quest` for today\'s quest.' }));
      return true;
    }
    const m = /^questchange:(select|confirm|cancel):([^:]+):([^:]+):(\d+)(?::([a-z,]+))?$/
      .exec(id);
    if (!m) return false;
    const [, action, invokerId, targetId, expiryStr, goalsStr] = m;
    const deny = async (desc) => {
      await interaction.reply(cardPayload(ctx, { flags: 64,
        title: 'quest goals', desc }));
      return true;
    };
    if (invokerId !== interaction.user.id)
      return deny('This goal picker belongs to another staff member. Run `/quest-change` yourself to change goals.');
    if (!ctx.canUse?.('quest-change', interaction.member))
      return deny('Only admins can change a member\'s quest goals.');
    if (Date.now() > Number(expiryStr))
      return deny('This goal picker expired. Run `/quest-change` again.');
    if (action === 'cancel') {
      await interaction.deferUpdate();
      await interaction.editReply(cardPayload(ctx, { edit: true,
        title: 'quest goals', desc: 'Cancelled — nothing was changed.',
        components: [] }));
      return true;
    }
    if (action === 'select') {
      const goals = cleanGoals(interaction.values || []);
      const max = Math.max(MAX_LOCKED_GOALS,
        lockedGoals(ctx.getDb().users?.[targetId] || {}).length);
      await interaction.deferUpdate();
      if (!goals.length || goals.length > max) {
        await interaction.editReply(cardPayload(ctx, { edit: true,
          title: 'quest goals',
          desc: `Pick between 1 and ${max} goals. Run \`/quest-change\` again.`,
          components: [] }));
        return true;
      }
      await interaction.editReply(cardPayload(ctx, { edit: true,
        title: 'quest goals',
        desc: `Set <@${targetId}>'s locked goals to:\n\n**${goals.map(goalLabel).join(' · ')}**\n\nTheir goal roles will be synced to match. If today's quest has not started, it rebuilds from these goals; if it has started, the new goals start tomorrow.`,
        components: [questChangeConfirmRow(invokerId, targetId,
          Number(expiryStr), goals)] }));
      return true;
    }
    // confirm — double-press guard, then instant ack.
    const guardKey = `${invokerId}:${targetId}:${expiryStr}`;
    if (confirmInFlight.has(guardKey)) {
      await interaction.deferUpdate().catch(() => {});
      return true;
    }
    confirmInFlight.add(guardKey);
    try {
      await interaction.deferUpdate();
      const goals = cleanGoals((goalsStr || '').split(','));
      const member = interaction.guild.members.cache.get(targetId)
        || await interaction.guild.members.fetch(targetId).catch(() => null);
      if (!member || member.user.bot || !goals.length) {
        await interaction.editReply(cardPayload(ctx, { edit: true,
          title: 'quest goals',
          desc: 'That member is no longer in the server, so nothing was changed.',
          components: [] }));
        return true;
      }
      const rec = ctx.user(targetId);
      const g = ensureGame(rec);
      const today = tzDateString(new Date(), userTimezone(rec));
      const todayQuest = (g.quests || []).find(q =>
        q.date === today && Array.isArray(q.items));
      const started = !!todayQuest &&
        (todayQuest.done || todayQuest.items.some(i => i.done));
      // Lock first, then sync roles: the member-update listener
      // sees the new lock and never reverts staff's own change.
      lockGoals(rec, goals);
      ctx.save();
      const map = await goalRoleMap(interaction.guild);
      let sync = { noRole: goals.filter(x => !map.primaryRole.has(x)) };
      let syncError = null;
      try {
        sync = await syncGoalRoles(member, goals, map,
          `quest goals changed by ${interaction.user.tag}`);
      } catch (e) { syncError = e; }
      // Today's quest: untouched rebuilds from the new goals
      // right away; started/done keeps today, new goals tomorrow.
      if (todayQuest && !started) todaysQuests(rec, targetId, today);
      ctx.save();
      await Promise.resolve(ctx.log?.(interaction.guild,
        'quest goals changed',
        `» **Member:** ${member.user.tag}\n\n» **By:** ${interaction.user.tag}\n\n» **Locked goals:** ${goals.map(goalLabel).join(' · ')}`,
        'mod')).catch(() => {});
      const lines = [
        `**${member.user.username}**'s locked goals are now **${goals.map(goalLabel).join(' · ')}**.`,
        started
          ? 'Today\'s quest already started, so it stays as it is — the new goals start tomorrow.'
          : 'Today\'s quest is built from the new goals.',
      ];
      if (sync.noRole.length)
        lines.push(`No role exists for ${sync.noRole.map(goalLabel).join(' · ')}, so ${sync.noRole.length === 1 ? 'that goal is' : 'those goals are'} locked in the bot only.`);
      if (syncError)
        lines.push('The goal roles could not be synced (check the bot role position) — the locked goals above still apply to quests.');
      await interaction.editReply(cardPayload(ctx, { edit: true,
        title: 'quest goals', desc: lines.join('\n\n'), components: [] }));
      return true;
    } finally {
      // Keep the guard a little past the edit so a queued second
      // press on the old message cannot re-apply the change.
      setTimeout(() => confirmInFlight.delete(guardKey), 10_000).unref?.();
    }
  },
  async onCommand(interaction, ctx) {
    // Instant ack first: onboarding lookup + card render must
    // never eat Discord's 3-second reply window.
    if (interaction.commandName === 'quest-change') {
      await interaction.deferReply({ flags: 64 }).catch(() => {});
      const respond = (payload) => interaction.editReply(payload);
      if (!ctx.canUse?.('quest-change', interaction.member))
        return respond(cardPayload(ctx, { title: 'admin only',
          desc: 'Only admins can change a member\'s quest goals.' }));
      const target = interaction.options.getUser('user', true);
      if (target.bot)
        return respond(cardPayload(ctx, { title: 'quest goals',
          desc: 'Bots do not have quest goals. Pick a member instead.' }));
      const member = interaction.guild.members.cache.get(target.id)
        || await interaction.guild.members.fetch(target.id).catch(() => null);
      if (!member)
        return respond(cardPayload(ctx, { title: 'quest goals',
          desc: 'That member is not in this server.' }));
      const rec = ctx.user(target.id);
      // Preselect the current locked goals (resolving/locking
      // from onboarding roles first when there is no lock yet).
      const current = await resolveMemberGoals(member, ctx, rec) || [];
      const expiry = Date.now() + QUEST_CHANGE_TTL_MS;
      const max = Math.max(MAX_LOCKED_GOALS, current.length);
      return respond(cardPayload(ctx, {
        title: 'quest goals',
        desc: `Change **${target.username}**'s locked quest goals.\n\nCurrent: ${current.length ? `**${current.map(goalLabel).join(' · ')}**` : 'not set yet'}\n\nPick 1–${max} goals below, then confirm. Their goal roles sync to match, and members cannot change goals themselves.`,
        components: [questChangeSelectRow(interaction.user.id,
          target.id, expiry, current)],
      }));
    }
    if (interaction.commandName !== 'quest') return;
    await interaction.deferReply().catch(() => {});
    const rec = ctx.user(interaction.user.id);
    // /quest timezone:<choice> sets their timezone once;
    // quests, streaks and DMs then follow it (da, 2027-01-01).
    const tzChoice = interaction.options?.getString?.('timezone');
    if (tzChoice && isKnownTimezone(tzChoice)) {
      rec.timezone = tzChoice; ctx.save();
    }
    const goals = await resolveMemberGoals(
      interaction.member || null, ctx, rec);
    if (!goals) {
      return interaction.editReply(cardPayload(ctx, {
        title: 'quest', desc: NO_GOALS_TEXT }));
    }
    const today = tzDateString(new Date(), userTimezone(rec));
    const quests = todaysQuests(rec, interaction.user.id, today);
    ctx.save();
    return interaction.editReply(await questPayload(interaction.user,
      nextQuest(quests), { done: quests[0].done,
        guild: interaction.guild, ctx }));
  },
};
