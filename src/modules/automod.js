import { Events } from 'discord.js';
import { checkContent, isFlooding, contentKey } from '../lib/automod.js';
import { logger } from '../lib/logger.js';
import {
  promotionCheck, recordPromotion, recordPromotionViolation,
  rebuildPromotionFromHistory, formatPromotionWait,
  isPromotionThreadStarter, markPromotionThreadStarter,
} from '../lib/promotion.js';

// Automod/security: ANY member link outside #promotion, mention
// spam, flood, repeats, scams. Caps allowed. Staff exempt.
// #promotion: links allowed, one member post every 24 hours (bot-enforced,
// persisted; Discord slowmode alone caps at 6 hours).
const recent = new Map(); // userId -> {times:[], lastKey, dup}
const CHANNEL_KEYS = ['promotion', 'advice', 'resources', 'help', 'partner',
  'progress', 'chat', 'intro', 'cmds', 'bump', 'rules', 'news', 'lvl'];
const channelKeyOf = (ctx, channel) => {
  if (!channel?.guild) return '';
  for (const key of CHANNEL_KEYS) {
    const id = ctx.channelId(channel.guild, key);
    if (id && (channel.id === id || channel.parentId === id)) return key;
  }
  return '';
};
const isPromotionChannel = (ctx, channel) =>
  channelKeyOf(ctx, channel) === 'promotion';

async function promotionNotice(ctx, member, channel, remainingMs) {
  const text = `One post every 24 hours in #promotion. ` +
    `You can post again in ${formatPromotionWait(remainingMs)}. ` +
    `Editing your first post is fine.`;
  const payload = { allowedMentions: { parse: [] },
    embeds: [ctx.embed('promotion cooldown', `${ctx.SEP}\n\n» ${text}\n\n${ctx.SEP}`)] };
  const dm = await member?.send(payload).then(() => true).catch(() => false);
  if (!dm && channel?.isTextBased()) {
    const note = await channel.send(payload).catch(() => null);
    if (note) setTimeout(() => note.delete().catch(() => {}), 10_000);
  }
}

const linkNoticeAt = new Map(); // userId -> last notice ts (anti-spam)
async function linkNotice(ctx, member, channel) {
  if (!member) return;
  const now = Date.now();
  if (now - (linkNoticeAt.get(member.id) || 0) < 60_000) return;
  linkNoticeAt.set(member.id, now);
  if (linkNoticeAt.size > 500)
    for (const [k, v] of linkNoticeAt) if (now - v > 300_000) linkNoticeAt.delete(k);
  const payload = { allowedMentions: { parse: [] },
    embeds: [ctx.embed('links', `${ctx.SEP}\n\n» Links are allowed only in #promotion. Your message was removed.\n\n${ctx.SEP}`)] };
  const dm = await member.send(payload).then(() => true).catch(() => false);
  if (!dm && channel?.isTextBased()) {
    const note = await channel.send(payload).catch(() => null);
    if (note) setTimeout(() => note.delete().catch(() => {}), 10_000);
  }
}

async function handlePromotionViolation(ctx, member, channel, remainingMs, what) {
  const db = ctx.getDb();
  const { violations, shouldLog } =
    recordPromotionViolation(db, member.id, Date.now());
  ctx.save();
  await promotionNotice(ctx, member, channel, remainingMs);
  if (shouldLog)
    await ctx.log(member.guild, 'promotion cooldown abuse',
      `» **Member:** ${member.user.tag}\n\n» **Channel:** <#${channel.id}>\n\n` +
      `» **Action:** ${what} deleted inside the 24 hour cooldown\n\n` +
      `» **Extra attempts:** ${violations}`, 'mod');
}

export default {
  name: 'automod',
  register(ctx) {
    // Catch-up: if promotion data was lost, rebuild the last 24 hours
    // from channel + active thread history. Never downgrades saved data.
    ctx.client.once(Events.ClientReady, () => {
      setTimeout(async () => {
        try {
          const guild = ctx.client.guilds.cache.get(ctx.config.guildId);
          const ch = guild && ctx.channelOf(guild, 'promotion');
          if (!ch?.isTextBased()) return;
          const hist = await ch.messages.fetch({ limit: 100 }).catch(() => null);
          const messages = hist ? [...hist.values()] : [];
          const active = await ch.threads?.fetchActive().catch(() => null);
          for (const thread of active?.threads.values() ?? [])
            if (thread.ownerId) messages.push({
              id: thread.id, authorId: thread.ownerId,
              createdTimestamp: thread.createdTimestamp });
          if (rebuildPromotionFromHistory(ctx.getDb(), messages)) ctx.save();
        } catch (e) { logger.error('promotion-catch-up', 'promotion catch-up', e.message); }
      }, 12_000);
    });
    // Edit bypass: post clean, edit in an invite — check edits too.
    // Editing the first #promotion post is allowed (no cooldown check).
    ctx.client.on(Events.MessageUpdate, async (_old, msg) => {
      try {
        if (!msg.guild || msg.author?.bot || !ctx.isEnabled('automod')) return;
        const own = (ctx.config.invite || '').split('/').pop();
        const reasons = checkContent(msg.content, own,
          { channelKey: channelKeyOf(ctx, msg.channel) });
        if (reasons.length && !ctx.isStaff(msg.member)) {
          ctx.automodDeletes?.mark(msg.id);
          await ctx.log(msg.guild, 'automod flag',
            `» **Member:** ${msg.author.tag}\n\n» **Channel:** <#${msg.channel.id}> (edited message)\n\n` +
            `» **Reason:** ${reasons.join(', ')}\n\n» **Deleted:** ${(msg.content || '').slice(0, 300)}`, 'mod');
          await msg.delete().catch(() => {});
          if (reasons.includes('link outside #promotion'))
            await linkNotice(ctx, msg.member, msg.channel);
        }
      } catch {}
    });
  },
  async onThreadCreate(thread, ctx) {
    if (!thread.guild || !isPromotionChannel(ctx, thread)) return;
    const owner = thread.ownerId
      ? await thread.guild.members.fetch(thread.ownerId).catch(() => null) : null;
    if (!owner || owner.user.bot || ctx.isStaff(owner)) return;
    const db = ctx.getDb();
    const check = promotionCheck(db, owner.id, thread.createdTimestamp || Date.now());
    if (!check.allowed) {
      await handlePromotionViolation(ctx, owner, thread, check.remainingMs, 'thread');
      await thread.delete('Promotion: one post every 24 hours').catch(() => {});
      return;
    }
    recordPromotion(db, owner.id, thread.createdTimestamp || Date.now(), '',
      { threadId: thread.id, threadStarterUsed: false });
    ctx.save();
  },
  async onMessage(msg, ctx) {
    const { config, log, isStaff } = ctx;
    const now = Date.now();
    const st = recent.get(msg.author.id) ?? { times: [], lastKey: '', dup: 0 };
    st.times = [...st.times.filter(t => now - t < 10_000), now];
    const key = contentKey(msg.content);
    st.dup = key && key === st.lastKey ? st.dup + 1 : 0; st.lastKey = key;
    recent.set(msg.author.id, st);
    if (recent.size > 500) for (const [k,v] of recent) if (now - (v.times.at(-1)||0) > 60_000) recent.delete(k);
    const channelKey = channelKeyOf(ctx, msg.channel);
    const reasons = checkContent(msg.content, (config.invite || '').split('/').pop(),
      { channelKey });
    if (isFlooding(st.times, now)) reasons.push('message flood');
    if (st.dup >= 2) reasons.push('repeated same message');
    if (reasons.length && !isStaff(msg.member)) {
      ctx.automodDeletes?.mark(msg.id);
      await log(msg.guild, 'automod flag',
        `» **Member:** ${msg.author.tag}\n\n» **Channel:** <#${msg.channel.id}>\n\n` +
        `» **Reason:** ${reasons.join(', ')}\n\n» **Deleted:** ${msg.content.slice(0, 300)}`, 'mod');
      await msg.delete().catch(() => {});
      if (reasons.includes('link outside #promotion'))
        await linkNotice(ctx, msg.member, msg.channel);
      return false;
    }
    // #promotion 24-hour cooldown, after automod so a deleted scam post
    // does not burn the member's one post. Reactions are untouched.
    if (channelKey === 'promotion' && !isStaff(msg.member)) {
      const db = ctx.getDb();
      if (isPromotionThreadStarter(db, msg.author.id, msg.channel.id)) {
        markPromotionThreadStarter(db, msg.author.id, msg.id); ctx.save();
        return true;
      }
      const check = promotionCheck(db, msg.author.id, msg.createdTimestamp || now);
      if (!check.allowed) {
        ctx.automodDeletes?.mark(msg.id);
        await msg.delete().catch(() => {});
        await handlePromotionViolation(ctx, msg.member, msg.channel,
          check.remainingMs, 'message');
        return false;
      }
      recordPromotion(db, msg.author.id, msg.createdTimestamp || now, msg.id,
        { threadId: '', threadStarterUsed: false });
      ctx.save();
    }
    return true; // false = stop later modules (message deleted)
  },
};
