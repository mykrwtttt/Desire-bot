import { Events } from 'discord.js';
import { stickyShouldRepost, STICKY_MIN_INTERVAL_MS } from '../lib/moderation.js';
import { BUMP_STICKY_TITLE, TOPGG_VOTE_URL } from '../config.js';
import { BUMP_STICKY_B64, INTRO_STICKY_B64, PROGRESS_STICKY_B64,
  ADVICE_BANNER_B64, HELP_FORUM_BANNER_B64, RESOURCES_BANNER_B64,
  PARTNER_BANNER_B64, CMDS_BANNER_B64 } from '../lib/cardAssets.js';
import { logger } from '../lib/logger.js';
import { linkButton, PANEL_COLORS } from '../lib/ui.js';

// Sticky embeds in #intro, #progress, #bump and #promotion. Posted on boot,
// after setup-on-boot has had time to create/fix channels) and reposted at
// the bottom as the channel moves. Old sticky is deleted, never duplicated:
// tracked id in data + history scan for own sticky title on boot.
// LOOP GUARD (solitary incident): ignore own/webhook/other-bot messages
// except DISBOARD bump reply, plus per-channel cooldown.
// Saved sticky text (data/config.json) from older Hinglish versions must
// never override the English defaults.
const HINGLISH = /\b(hai|karo|kar|rha|raha|wala|wali|subah|raat|aaj|kal|bhi|aur|tum|kuch|koi|roz|abhi|phir|chahiye|bina|saath|liye|gaya|gayi|mila|ni|bhai|dost|samajh|theek|accha|hota|hoti|karna|karke|sirf|kyunki|lekin|agar|yaha|waha|kabhi|hamesha)\b/i;
const cleanText = (t) => (t && !HINGLISH.test(t) ? t : '');
// Progress, bump and intro stickies are the photo card ONLY (da,
// 2026-12-30): one image embed, no duplicate text above/under
// it. The cards themselves carry every word; the bump card's
// Top.gg vote stays clickable as one link button under it.
// Banners (purple quest frame) rendered once per boot and
// reused on every sticky refresh; the message still edits/reposts
// in place exactly like the other stickies, never duplicated.
let progressBanner = null, bumpBanner = null, introBanner = null;
// Long instruction sticky (promotion) is embed-only:
// the words are the content, no photo repeating them (da audit).
const stickyCardPayload = (ctx, key, title, desc) => ({
  allowedMentions: { parse: [] },
  embeds: [ctx.embed(title, desc)],
});
// Progress card is da's finished image, sent as-is (2026-12-30).
const progressBannerFile = () => ({
  attachment: progressBanner ??= Buffer.from(PROGRESS_STICKY_B64, 'base64'),
  name: 'progress-sticky.webp' });
// Bump card is da's finished image, sent as-is (2026-12-30).
const bumpBannerFile = () => ({
  attachment: bumpBanner ??= Buffer.from(BUMP_STICKY_B64, 'base64'),
  name: 'bump-sticky.webp' });
// Intro card is da's finished image, sent as-is (2026-12-30).
const introBannerFile = () => ({
  attachment: introBanner ??= Buffer.from(INTRO_STICKY_B64, 'base64'),
  name: 'intro-sticky.webp' });
const TITLES = {
  intro: 'introduce yourself',
  progress: 'your daily progress',
  promotion: 'promotion',
};
// Channel/forum banners (da, 2026-12-30): embed image only, no
// mention, embed color matching its own picture. Cmds is PINNED
// ON BOOT ONLY — never sticky-reposted. Forums cannot take a
// sticky message, so the banner is a pinned, locked thread
// created on boot only if missing. Chat/news banners were
// removed as pointless (da, 2026-12-30): boot deletes the bot's
// own old pinned banner messages there, nothing else.
const BANNERS = {
  cmds: { b64: CMDS_BANNER_B64, file: 'cmds-banner.webp',
    color: PANEL_COLORS.cmds },
  advice: { b64: ADVICE_BANNER_B64, file: 'advice-banner.webp',
    color: PANEL_COLORS.advice, thread: 'Ask for advice — start here' },
  help: { b64: HELP_FORUM_BANNER_B64, file: 'help-banner.webp',
    color: PANEL_COLORS.helpForum, thread: 'Need help? — start here' },
  resources: { b64: RESOURCES_BANNER_B64, file: 'resources-banner.webp',
    color: PANEL_COLORS.resources, thread: 'Resources — start here' },
  partner: { b64: PARTNER_BANNER_B64, file: 'partner-banner.webp',
    color: PANEL_COLORS.partner, thread: 'Partners — start here' },
};
// Retired banner files: only the bot's own pinned messages
// carrying these are deleted on boot (chat/news cleanup).
const RETIRED_BANNERS = { chat: 'chat-banner.webp',
  news: 'news-banner.webp' };
const bannerPayload = (ctx, key) => ({
  allowedMentions: { parse: [] },
  embeds: [ctx.embed('', '', { author: false,
    image: `attachment://${BANNERS[key].file}`,
    color: BANNERS[key].color })],
  files: [{ attachment: Buffer.from(BANNERS[key].b64, 'base64'),
    name: BANNERS[key].file }],
});
const hasBanner = (msgs, key, botId) => [...(msgs?.values?.() || msgs || [])]
  .some(m => m.author?.id === botId &&
    ([...(m.attachments?.values?.() || [])].some(a => a.name === BANNERS[key].file) ||
     (m.embeds || []).some(e => e.image?.url?.includes(BANNERS[key].file))));
async function ensurePinnedBanner(ctx, guild, key) {
  const ch = ctx.channelOf(guild, key);
  if (!ch?.isTextBased() || !ch.messages?.fetchPins) return;
  const pins = await ch.messages.fetchPins().catch(() => null);
  if (pins && hasBanner(pins.items?.map(i => i.message) || pins, key,
      ctx.client.user.id)) return; // already pinned: touch nothing
  const msg = await ch.send(bannerPayload(ctx, key)).catch(() => null);
  if (msg) await msg.pin().catch(() => {});
}
async function removeRetiredBanner(ctx, guild, key) {
  const ch = ctx.channelOf(guild, key);
  if (!ch?.isTextBased() || !ch.messages?.fetchPins) return;
  const file = RETIRED_BANNERS[key];
  const pins = await ch.messages.fetchPins().catch(() => null);
  for (const m of pins?.items?.map(i => i.message) || pins || []) {
    if (m.author?.id !== ctx.client.user.id) continue;
    const own = [...(m.attachments?.values?.() || [])]
        .some(a => a.name === file) ||
      (m.embeds || []).some(e => e.image?.url?.includes(file));
    if (own) await m.delete().catch(() => {});
  }
}
async function ensureForumBanner(ctx, guild, key) {
  const ch = ctx.channelOf(guild, key);
  if (!ch?.threads?.create) return;
  const active = await ch.threads.fetchActive().catch(() => null);
  const existing = [...(active?.threads.values() || [])]
    .find(t => t.ownerId === ctx.client.user.id &&
      t.name === BANNERS[key].thread);
  if (existing) {
    if (!existing.pinned) await existing.pin().catch(() => {});
    return;
  }
  const thread = await ch.threads.create({
    name: BANNERS[key].thread,
    message: bannerPayload(ctx, key),
    reason: 'Desire forum banner (da, 2026-12-30)',
  }).catch((e) => { logger.error('forum-banner', key, e.message); return null; });
  if (!thread) return;
  await thread.pin().catch(() => {});
  await thread.setLocked(true, 'forum banner').catch(() => {});
}

export default {
  name: 'sticky',
  register(ctx) {
    this.ctx = ctx;
    this.timers = {};
    this.lastRefreshAt = {};
    ctx.client.on(Events.MessageCreate, (msg) => {
      if (!msg.guild || !ctx.isEnabled('sticky')) return;
      if (!this.keyFor(msg.channel)) return;
      if (!stickyShouldRepost(
        { authorId: msg.author.id, authorBot: msg.author.bot, webhookId: msg.webhookId },
        ctx.client.user?.id, 0)) return; // cooldown defers in schedule(), never drops
      this.schedule(msg.channel);
    });
    ctx.client.once(Events.ClientReady, async (c) => {
      // Wait for bootsetup, then post every sticky (retry once if a channel
      // was only just created and cache is cold).
      for (const delay of [8_000, 30_000]) {
        setTimeout(async () => {
          const guild = c.guilds.cache.get(ctx.config.guildId);
          if (!guild) return;
          await guild.channels.fetch().catch(() => {});
          for (const key of ['intro', 'progress', 'bump', 'promotion']) {
            const ch = ctx.channelOf(guild, key);
            if (ch?.isTextBased()) this.schedule(ch, 1_000);
          }
          // Banners: pinned-on-boot only, never reposted.
          await ensurePinnedBanner(ctx, guild, 'cmds').catch(() => {});
          // Retired chat/news banners: delete own pinned ones.
          for (const key of Object.keys(RETIRED_BANNERS))
            await removeRetiredBanner(ctx, guild, key).catch(() => {});
          for (const key of ['advice', 'help', 'resources', 'partner'])
            await ensureForumBanner(ctx, guild, key).catch(() => {});
        }, delay);
      }
    });
  },
  keyFor(channel) {
    const { channelId } = this.ctx;
    for (const key of ['intro', 'progress', 'bump', 'promotion'])
      if (channel.id === channelId(channel.guild, key)) return key;
    return null;
  },
  payloadFor(channel) {
    const { config, SEP, embed } = this.ctx;
    const key = this.keyFor(channel);
    if (key === 'bump')
      // Photo embed only: a single image embed, no text above it,
      // plus the one clickable Top.gg vote button under it.
      return { allowedMentions: { parse: [] },
        embeds: [embed('', '', { author: false,
          image: 'attachment://bump-sticky.webp', color: PANEL_COLORS.bump })],
        files: [bumpBannerFile()],
        components: this.ctx.buttons
          ? this.ctx.buttons([linkButton('Vote on Top.gg', TOPGG_VOTE_URL)])
          : [] };
    if (key === 'intro')
      // Photo embed only: a single image embed, nothing else.
      return { allowedMentions: { parse: [] },
        embeds: [embed('', '', { author: false,
          image: 'attachment://intro-sticky.webp', color: PANEL_COLORS.intro })],
        files: [introBannerFile()] };
    if (key === 'promotion')
      return stickyCardPayload(this.ctx, key, TITLES.promotion,
        `${SEP}\n\nShare your server, social or project link here.\n\n${SEP}\n\n` +
        `📣 **Links belong here only** — links in every other channel are removed.\n\n` +
        `🕐 **One post every 24 hours** — edit your post if something changes.\n\n` +
        `🤝 **One post per project** — no repeat spam, scams, NSFW or fake giveaways.\n\n` +
        `🔕 **No mass mentions** — do not ping everyone, here or roles.\n\n${SEP}\n\n` +
        `Staff may remove posts that break these rules.`);
    if (key === 'progress')
      // Photo embed only: a single image embed, nothing else.
      return { allowedMentions: { parse: [] },
        embeds: [embed('', '', { author: false,
          image: 'attachment://progress-sticky.webp', color: PANEL_COLORS.progress })],
        files: [progressBannerFile()] };
    return null;
  },
  schedule(channel, delay = 3_000) {
    const wait = Math.max(delay,
      STICKY_MIN_INTERVAL_MS - (Date.now() - (this.lastRefreshAt?.[channel.id] || 0)));
    clearTimeout(this.timers[channel.id]);
    this.timers[channel.id] = setTimeout(() => this.refresh(channel), wait);
  },
  async refresh(channel) {
    this.locks ??= {};
    if (this.locks[channel.id]) { this.dirty ??= {}; this.dirty[channel.id] = true; return; }
    this.locks[channel.id] = true;
    try { await this.refreshInner(channel); } finally {
      this.locks[channel.id] = false;
      if (this.dirty?.[channel.id]) { this.dirty[channel.id] = false; this.schedule(channel, 1_000); }
    }
  },
  async refreshInner(channel) {
    const { getDb, save, client } = this.ctx;
    const payload = this.payloadFor(channel); if (!payload) return;
    this.lastRefreshAt ??= {};
    const db = getDb();
    // Fast path: once this boot has history-scanned the channel (dedupe),
    // the tracked id is authoritative — no 50-message fetch per refresh.
    this.scanned ??= {};
    let oldId = db.sticky[channel.id];
    if (!this.scanned[channel.id]) {
      const title = payload.embeds.map(e => e.data.title).find(Boolean);
      const hist = await channel.messages.fetch({ limit: 50 }).catch(() => null);
      if (hist) this.scanned[channel.id] = true; // failed scan retries next refresh
      // The photo-only progress/bump stickies have no title, and
      // the old text+photo ones must still be found and replaced,
      // not left behind as duplicates: match old title or banner.
      oldId = hist?.find(m => m.author.id === client.user.id &&
        (m.embeds.some(e =>
          [title, `🤍 ${title}`, `📸 ${title}`,
            TITLES.progress, `📸 ${TITLES.progress}`,
            TITLES.intro, `👋 ${TITLES.intro}`,
            BUMP_STICKY_TITLE].includes(e.title) ||
          e.image?.url?.includes('progress-sticky') ||
          e.image?.url?.includes('bump-sticky') ||
          e.image?.url?.includes('intro-sticky')) ||
         [...(m.attachments?.values?.() || [])].some(a =>
           ['progress-sticky.png', 'progress-sticky.webp', 'bump-sticky.png', 'bump-sticky.webp',
            'intro-sticky.png', 'intro-sticky.webp'].includes(a.name))))?.id
        || oldId;
    }
    // Edit in place when the sticky is already the bottom message
    // (boot/content refresh); only repost when it must move to bottom.
    if (oldId && channel.lastMessageId === oldId) {
      const old = await channel.messages.fetch(oldId).catch(() => null);
      if (old && await old.edit({ content: '', components: [],
          ...payload, components: payload.components || [],
          ...(payload.files ? { attachments: [] } : {}) })
          .then(() => true).catch(() => false)) {
        this.lastRefreshAt[channel.id] = Date.now();
        db.sticky[channel.id] = old.id; save();
        return;
      }
    }
    const msg = await channel.send(payload).catch(() => null);
    if (!msg) return;
    this.lastRefreshAt[channel.id] = Date.now();
    db.sticky[channel.id] = msg.id; save();
    if (oldId && oldId !== msg.id) await channel.messages.delete(oldId).catch(() => {});
  },
  async onMessage() { return true; },
};
