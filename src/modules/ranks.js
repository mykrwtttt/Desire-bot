import { Events } from 'discord.js';
import { UI_BUTTONS, actionButton } from '../lib/ui.js';
import { xpForLevel, XP_DAILY_GAIN_CAP } from '../lib/xp.js';
import { RANKS, nextRank } from '../lib/game.js';
import { headerCardPng, rankUpCardPng } from '../lib/playerCard.js';
import { logger } from '../lib/logger.js';

// Ranks card: one fixed message in the ranks channel, same theme as
// the quest / leaderboard / shop cards — fixed header image on top
// (headerCardPng), details embed below it, author "Desire" with the
// bot logo. Posted/edited in place on boot like the rules card:
// tracked message id, else pin/history scan for the bot's own Ranks
// card. Never duplicated, never delete + repost. If no ranks channel
// exists the bot does nothing — it never creates a channel.
export const RANKS_TITLE = 'Ranks';

// mention(key) -> '<#id>' or '#name' fallback, like the rules guide.
export function ranksText(mention, SEP, config = {}) {
  const xpMin = config.xpMin ?? 15, xpMax = config.xpMax ?? 25;
  const cooldown = config.xpCooldownSec ?? 60;
  const table = RANKS
    .map(([level, rank]) =>
      `» **Rank ${rank}** — level ${level} · ${xpForLevel(level).toLocaleString('en-US')} XP total`)
    .join('\n\n');
  return `${SEP}\n\n` +
    `**How ranks work in Desire**\n\n` +
    `Your hunter rank is proof of showing up. It grows from real progress and daily quests, not from talking.\n\n` +
    `${SEP}\n\n` +
    `📸 **Earning XP**\n\n` +
    `» Post a **photo** of your progress in ${mention('progress')} — **${xpMin}–${xpMax} XP** per photo, one gain per **${cooldown} seconds**, up to **${XP_DAILY_GAIN_CAP} gains a day**.\n\n` +
    `» Complete your **daily quest** — quest rewards give **XP + 20 coins**. Miss a quest and you lose **20 XP** once, then a new quest comes tomorrow. No shame.\n\n` +
    `» Chat gives **no XP**. Chat, intro, help, resources and partner give no XP, and text-only posts in ${mention('progress')} give no XP either.\n\n` +
    `» Reposting the same photo does not count again. Real progress only — fake progress helps no one.\n\n` +
    `${SEP}\n\n` +
    `🏆 **Hunter ranks**\n\n${table}\n\n` +
    `» Your rank role and the rank in your nickname update automatically. Level ups are announced in ${mention('lvl')}; rank upgrades are announced here, with your rank-up card.\n\n` +
    `» **@lvl 5** — external emojis and stickers, attach files, embed links, threads, stream and soundboard.\n\n` +
    `» **@lvl 10** — everything from lvl 5, plus private threads, change your nickname and priority speaker in voice.\n\n` +
    `» Staff roles are never earned by XP.\n\n` +
    `${SEP}\n\n` +
    `🔥 **Streaks are separate**\n\n` +
    `» A progress photo on consecutive days builds your streak. One photo counts for both your streak and your XP.\n\n` +
    `${SEP}\n\n` +
    `» \`/quest\` — pick your goal, get your daily quest\n\n` +
    `» \`/profile\` — your hunter card: rank, level, streak, coins, guild\n\n` +
    `» \`/leaderboard\` — the top players by XP\n\n` +
    `» \`/coins shop\` — spend coins on hunter card perks\n\n` +
    `» Run commands in ${mention('cmds')}.\n\n` +
    `${SEP}\n\n` +
    `Show up today. Post the photo. Get a little better every day.`;
}

// Find the ranks channel: configured id/exact name first, then any
// text channel whose name is "ranks" once decoration (﹒, 《》, spaces)
// is stripped — da's channel is ﹒ranks, not plain "ranks".
export function findRanksChannel(guild, ctx) {
  const direct = ctx.channelOf?.(guild, 'ranks');
  if (direct?.isTextBased?.()) return direct;
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return [...(guild?.channels?.cache?.values?.() || [])]
    .find(c => norm(c.name) === 'ranks' && c.isTextBased?.()) || null;
}

// Filled rank-up template photo for a user (avatar fetched live).
export async function rankUpCardFor(user,
  { oldRank = '', rank, level = 0, xp = 0 } = {}) {
  const rankLevel = RANKS.find(([, r]) => r === rank)?.[0] ?? 0;
  const next = nextRank(level);
  const xpInRank = Math.max(0, xp - xpForLevel(rankLevel));
  const xpSpan = next ? xpForLevel(next[0]) - xpForLevel(rankLevel) : 0;
  let avatar = null;
  try {
    const url = user.displayAvatarURL({ extension: 'png', size: 256 });
    const res = await fetch(url);
    if (res.ok) avatar = Buffer.from(await res.arrayBuffer());
  } catch { /* empty circle stays */ }
  return rankUpCardPng({ username: user.username, level, oldRank,
    rank, xp: xpInRank, xpNext: xpSpan, avatar });
}

// Rank upgrade announcement (da, 2026-12-30): the ranks channel is
// like the lvl channel, but for rank upgrades — @user mention, then
// their filled rank-up template photo below it. Nothing else.
export async function announceRankUp(guild, ctx, user, data = {}) {
  const ch = findRanksChannel(guild, ctx);
  if (!ch || !user || !data.rank) return null;
  const card = await rankUpCardFor(user, data);
  return ch.send({ content: `<@${user.id}>`,
    allowedMentions: { parse: [], users: [user.id] },
    files: [{ attachment: card, name: 'rank-up.png' }] }).catch(() => null);
}

const isOwnRanksCard = (m, botId) =>
  m?.author?.id === botId && (m.embeds || []).some(e => e.title === RANKS_TITLE);

async function ensureRanks(guild, ctx) {
  const ch = findRanksChannel(guild, ctx);
  if (!ch) return null; // no ranks channel: do nothing, create nothing
  const db = ctx.getDb(); db.ranks ??= {};
  const mention = (key) => {
    const c = ctx.channelOf(guild, key);
    return c ? `<#${c.id}>` : `#${key}`;
  };
  // Fixed header image on top + details below it, in one message —
  // same card theme as leaderboard / shop / guild pages.
  const payload = { allowedMentions: { parse: [] },
    embeds: [
      ctx.embed('', '', { author: false, image: 'attachment://header.png' }),
      ctx.embed(RANKS_TITLE, ranksText(mention, ctx.SEP, ctx.config)),
    ],
    components: ctx.buttons ? ctx.buttons([
      actionButton(UI_BUTTONS.leaderboard, 'Leaderboard'),
      ...(ctx.channelButtons ? ctx.channelButtons(guild, [['Post progress', 'progress']]) : []),
    ]) : [],
    files: [{ attachment: headerCardPng('Ranks', 'E to SS · progress photos + daily quests'),
      name: 'header.png' }],
  };
  const pins = await ch.messages.fetchPins().catch(() => null);
  let msg = (pins?.items?.map(i => i.message) || [])
    .find(m => isOwnRanksCard(m, ctx.client.user.id)) || null;
  if (!msg) {
    const hist = await ch.messages.fetch({ limit: 50 }).catch(() => null);
    msg = [...(hist?.values?.() || [])]
      .find(m => isOwnRanksCard(m, ctx.client.user.id)) || null;
  }
  if (!msg && db.ranks[guild.id])
    msg = await ch.messages.fetch(db.ranks[guild.id]).catch(() => null);
  if (msg) {
    // Edit in place; if re-attaching the header fails, edit text/buttons only.
    await msg.edit(payload).catch(() =>
      msg.edit({ allowedMentions: { parse: [] }, embeds: payload.embeds, components: payload.components }).catch(() => {}));
    if (!msg.pinned) await msg.pin().catch(() => {});
  } else {
    msg = await ch.send(payload).catch(() => null);
    if (msg) await msg.pin().catch(() => {});
  }
  if (msg) { db.ranks[guild.id] = msg.id; ctx.save(); }
  // Cleanup: only the bot's own duplicate Ranks cards. Anything da or
  // anyone else posted in the channel is never touched.
  const hist = await ch.messages.fetch({ limit: 50 }).catch(() => null);
  for (const m of hist?.values() ?? []) {
    if (msg && m.id === msg.id) continue;
    if (isOwnRanksCard(m, ctx.client.user.id)) await m.delete().catch(() => {});
  }
  return msg;
}

export { ensureRanks };
export default {
  name: 'ranks',
  register(ctx) {
    ctx.client.once(Events.ClientReady, (c) => {
      // After bootsetup + rules (12s), so channel resolution is settled.
      setTimeout(async () => {
        const guild = c.guilds.cache.get(ctx.config.guildId);
        if (guild && ctx.isEnabled('ranks'))
          await ensureRanks(guild, ctx).catch(e => logger.error('ranks', e.message));
      }, 14_000);
    });
    ctx.client.on(Events.GuildCreate, (g) => {
      if (g.id === ctx.config.guildId)
        setTimeout(() => ensureRanks(g, ctx).catch(() => {}), 14_000);
    });
  },
};
