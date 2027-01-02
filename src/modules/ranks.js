import { Events, EmbedBuilder } from 'discord.js';
import { EMBED_COLOR } from '../lib/ui.js';
import { normalizeKey as norm } from '../lib/shared.js';
import { rankUpCardPng } from '../lib/playerCard.js';
import { logger } from '../lib/logger.js';
import { getBootCache, isFresh } from '../lib/bootCache.js';
import { nicknameWithRank, rankForXp } from '../lib/rank.js';
import { syncRankRole } from '../lib/autorole.js';

// Ranks channel (da, 2026-12-30): ONLY rank-up announcements live
// here, for rank upgrades only. No pinned info
// card — on boot the bot deletes its own old Ranks card if present
// and never posts it again. Member messages and rank-up
// announcements are never touched.

// Find the ranks channel: configured id/exact name first, then any
// text channel whose name is "ranks" once decoration (﹒, 《》, spaces)
// is stripped — da's channel is ﹒ranks, not plain "ranks".
export function findRanksChannel(guild, ctx) {
  const direct = ctx.channelOf?.(guild, 'ranks');
  if (direct?.isTextBased?.()) return direct;
  return [...(guild?.channels?.cache?.values?.() || [])]
    .find(c => norm(c.name) === 'ranks' && c.isTextBased?.()) || null;
}

// Filled rank-up template photo for a user (avatar fetched live).
export async function rankUpCardFor(user,
  { oldRank = '', rank } = {}) {
  let avatar = null;
  try {
    const url = user.displayAvatarURL({ extension: 'png', size: 256 });
    const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
    if (res.ok) avatar = Buffer.from(await res.arrayBuffer());
  } catch { /* empty circle stays */ }
  return rankUpCardPng({ username: user.username, oldRank, rank, avatar });
}

// Rank upgrade announcement: @user mention on top, then ONE
// embed with their filled rank-up card image (da, 2026-12-30),
// embed color matching the card art. Nothing else.
export async function announceRankUp(guild, ctx, user, data = {}) {
  const ch = findRanksChannel(guild, ctx);
  if (!ch || !user || !data.rank) return null;
  const card = await rankUpCardFor(user, data);
  return ch.send({ content: `<@${user.id}>`,
    allowedMentions: { parse: [], users: [user.id] },
    embeds: [new EmbedBuilder().setColor(EMBED_COLOR)
      .setImage('attachment://rank-up.png')],
    files: [{ attachment: card, name: 'rank-up.png' }] }).catch(() => null);
}

// Old pinned info card, identified by its embed title. Only the
// bot's own card is ever deleted.
const isOwnRanksCard = (m, botId) =>
  m?.author?.id === botId && (m.embeds || []).some(e => e.title === 'Ranks');

export async function cleanupRanksCard(guild, ctx) {
  const ch = findRanksChannel(guild, ctx);
  if (!ch) return 0;
  const db = ctx.getDb(); db.ranks ??= {};
  // Once a full pins+history scan verified no old card (and no
  // tracked card id exists), skip re-scanning every restart; the
  // bot never posts that card again. Re-verify weekly, and any
  // tracked id or doubt runs the full cleanup as before.
  const cache = getBootCache(db);
  if (!db.ranks[guild.id] && isFresh(cache.ranksCardCleanAt)) return 0;
  const found = new Map();
  const pins = await ch.messages.fetchPins().catch(() => null);
  for (const i of pins?.items || [])
    if (isOwnRanksCard(i.message, ctx.client.user.id))
      found.set(i.message.id, i.message);
  const hist = await ch.messages.fetch({ limit: 50 }).catch(() => null);
  for (const m of hist?.values() ?? [])
    if (isOwnRanksCard(m, ctx.client.user.id)) found.set(m.id, m);
  if (db.ranks[guild.id] && !found.has(db.ranks[guild.id])) {
    const m = await ch.messages.fetch(db.ranks[guild.id]).catch(() => null);
    if (m && isOwnRanksCard(m, ctx.client.user.id)) found.set(m.id, m);
  }
  let deleted = 0;
  for (const m of found.values())
    if (await m.delete().then(() => true).catch(() => false)) deleted++;
  if (db.ranks[guild.id]) { delete db.ranks[guild.id]; }
  // Only a scan that actually read pins AND history may mark clean.
  if (pins && hist && deleted === found.size) {
    cache.ranksCardCleanAt = Date.now(); ctx.save();
  } else if (deleted) ctx.save();
  if (deleted) logger.info('ranks', `removed old pinned Ranks card (${deleted})`);
  return deleted;
}

export default {
  name: 'ranks',
  register(ctx) {
    // Nickname rank repair: a member editing their nickname
    // gets the "[E Rank]" suffix put back.
    ctx.client.on(Events.GuildMemberUpdate, async (oldM, newM) => {
      try {
        if (newM.guild.id !== ctx.config.guildId || newM.user.bot) return;
        if (oldM.nickname !== newM.nickname &&
            newM.nickname !== nicknameWithRank(newM.displayName,
              rankForXp(ctx.getDb().users[newM.id]?.xp || 0)))
          await syncRankRole(newM, ctx);
      } catch {}
    });
    ctx.client.once(Events.ClientReady, (c) => {
      setTimeout(async () => {
        const guild = c.guilds.cache.get(ctx.config.guildId);
        if (guild && ctx.isEnabled('ranks'))
          await cleanupRanksCard(guild, ctx).catch(e => logger.error('ranks', e.message));
      }, 14_000);
    });
  },
};
