import { Events } from 'discord.js';
import { stickyShouldRepost, STICKY_MIN_INTERVAL_MS } from '../lib/moderation.js';
import { BUMP_STICKY_TITLE, TOPGG_VOTE_URL } from '../config.js';
import { BUMP_STICKY_B64, INTRO_STICKY_B64, PROGRESS_STICKY_B64,
  ADVICE_BANNER_B64, HELP_FORUM_BANNER_B64 } from '../lib/cardAssetsBanners.js';
import { RESOURCES_BANNER_B64,
  PARTNER_BANNER_B64, CMDS_BANNER_B64 } from '../lib/cardAssetsBanners2.js';
import { logger } from '../lib/logger.js';
import { getBootCache, isFresh, hashValue } from '../lib/bootCache.js';
import { linkButton } from '../lib/ui.js';

// Sticky embeds in #intro, #progress and #bump. Posted on boot,
// after setup-on-boot has run) and reposted at
// the bottom as the channel moves. Old sticky is deleted, never duplicated:
// tracked id in data + history scan for own sticky title on boot.
// LOOP GUARD (solitary incident): ignore own/webhook/other-bot messages
// except DISBOARD bump reply, plus per-channel cooldown.
// Progress, bump and intro stickies are the photo card ONLY (da,
// 2026-12-30): one image embed, no duplicate text above/under
// it. The cards themselves carry every word; the bump card's
// Top.gg vote stays clickable as one link button under it.
// Banners (purple quest frame) rendered once per boot and
// reused on every sticky refresh; the message still edits/reposts
// in place exactly like the other stickies, never duplicated.
let progressBanner = null, bumpBanner = null, introBanner = null;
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
};
// Channel/forum banners (da, 2026-12-30): embed image only, no
// mention. Embed color is the one EMBED_COLOR everywhere
// (da, 2026-12-31). Cmds is PINNED
// ON BOOT ONLY — never sticky-reposted. Forums cannot take a
// sticky message, so the banner is a pinned, locked thread
// created on boot only if missing. Chat/news banners were
// removed as pointless (da, 2026-12-30): boot deletes the bot's
// own old pinned banner messages there, nothing else.
const BANNERS = {
  cmds: { b64: CMDS_BANNER_B64, file: 'cmds-banner.webp' },
  advice: { b64: ADVICE_BANNER_B64, file: 'advice-banner.webp',
    thread: 'Ask for advice — start here' },
  help: { b64: HELP_FORUM_BANNER_B64, file: 'help-banner.webp',
    thread: 'Need help? — start here' },
  resources: { b64: RESOURCES_BANNER_B64, file: 'resources-banner.webp',
    thread: 'Resources — start here' },
  partner: { b64: PARTNER_BANNER_B64, file: 'partner-banner.webp',
    thread: 'Partners — start here' },
};
// Retired banner files: only the bot's own pinned messages
// carrying these are deleted on boot (chat/news cleanup).
const RETIRED_BANNERS = { chat: 'chat-banner.webp',
  news: 'news-banner.webp' };
const bannerPayload = (ctx, key) => ({
  allowedMentions: { parse: [] },
  embeds: [ctx.embed('', '', { author: false,
    image: `attachment://${BANNERS[key].file}` })],
  files: [{ attachment: Buffer.from(BANNERS[key].b64, 'base64'),
    name: BANNERS[key].file }],
});
const hasBanner = (msgs, key, botId) => [...(msgs?.values?.() || msgs || [])]
  .some(m => m.author?.id === botId &&
    ([...(m.attachments?.values?.() || [])].some(a => a.name === BANNERS[key].file) ||
     (m.embeds || []).some(e => e.image?.url?.includes(BANNERS[key].file))));
async function ensurePinnedBanner(ctx, guild, key) {
  const ch = ctx.channelOf(guild, key);
  if (!ch?.isTextBased() || !ch.messages?.fetchPins) return false;
  const pins = await ch.messages.fetchPins().catch(() => null);
  if (!pins) return false; // doubt: never risk a duplicate banner
  if (hasBanner(pins.items?.map(i => i.message) || pins, key,
      ctx.client.user.id)) return true; // already pinned: touch nothing
  const msg = await ch.send(bannerPayload(ctx, key)).catch(() => null);
  if (!msg) return false;
  await msg.pin().catch(() => {});
  return true;
}
async function removeRetiredBanner(ctx, guild, key) {
  const ch = ctx.channelOf(guild, key);
  if (!ch?.isTextBased() || !ch.messages?.fetchPins) return false;
  // Once verified clean, never re-check: the bot no longer posts
  // these banners, so they cannot come back on their own.
  const cache = getBootCache(ctx.getDb());
  cache.retiredBanners ??= {};
  if (cache.retiredBanners[key]) return true;
  const file = RETIRED_BANNERS[key];
  const pins = await ch.messages.fetchPins().catch(() => null);
  if (!pins) return false;
  for (const m of pins?.items?.map(i => i.message) || pins || []) {
    if (m.author?.id !== ctx.client.user.id) continue;
    const own = [...(m.attachments?.values?.() || [])]
        .some(a => a.name === file) ||
      (m.embeds || []).some(e => e.image?.url?.includes(file));
    if (own) await m.delete().catch(() => {});
  }
  cache.retiredBanners[key] = Date.now(); ctx.save();
  return true;
}
async function ensureForumBanner(ctx, guild, key) {
  const ch = ctx.channelOf(guild, key);
  if (!ch?.threads?.create) return false;
  // Gateway cache first: an existing banner thread there needs no
  // REST listing. Only when it is not in cache do we fetch active
  // threads to confirm before creating (never duplicate).
  const cached = [...(guild.channels.cache.values() || [])]
    .find(t => t.parentId === ch.id && t.ownerId === ctx.client.user.id &&
      t.name === BANNERS[key].thread);
  if (cached) {
    if (!cached.pinned) await cached.pin().catch(() => {});
    return true;
  }
  const active = await ch.threads.fetchActive().catch(() => null);
  if (!active) return false;
  const existing = [...(active?.threads.values() || [])]
    .find(t => t.ownerId === ctx.client.user.id &&
      t.name === BANNERS[key].thread);
  if (existing) {
    if (!existing.pinned) await existing.pin().catch(() => {});
    return true;
  }
  const tag = ch.availableTags?.[0]?.id;
  const thread = await ch.threads.create({
    name: BANNERS[key].thread,
    ...(tag ? { appliedTags: [tag] } : {}),
    message: bannerPayload(ctx, key),
    reason: 'Desire forum banner (da, 2026-12-30)',
  }).catch((e) => { logger.error('forum-banner', key, e.message); return null; });
  if (!thread) return false;
  await thread.pin().catch(() => {});
  await thread.setLocked(true, 'forum banner').catch(() => {});
  return true;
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
      // Boot work runs ONCE (it used to run at 8s and again at
      // 30s, redoing every fetch/post). Only the pieces that
      // failed or whose channel was not in cache yet retry at 30s.
      const bootRun = async (only = null) => {
        const guild = c.guilds.cache.get(ctx.config.guildId);
        if (!guild) return ['all'];
        const failed = [];
        const want = (key) => !only || only.includes(key);
        for (const key of ['intro', 'progress', 'bump']) {
          if (!want(key)) continue;
          let ch = ctx.channelOf(guild, key);
          if (!ch) { // cold cache doubt: one fetch, then re-look
            await guild.channels.fetch().catch(() => {});
            ch = ctx.channelOf(guild, key);
          }
          if (ch?.isTextBased()) this.schedule(ch, 1_000);
          else failed.push(key);
        }
        if (want('cmds') &&
            !await ensurePinnedBanner(ctx, guild, 'cmds').catch(() => false))
          failed.push('cmds');
        for (const key of Object.keys(RETIRED_BANNERS))
          if (want(key) &&
              !await removeRetiredBanner(ctx, guild, key).catch(() => false))
            failed.push(key);
        for (const key of ['advice', 'help', 'resources', 'partner'])
          if (want(key) &&
              !await ensureForumBanner(ctx, guild, key).catch(() => false))
            failed.push(key);
        return failed;
      };
      setTimeout(async () => {
        const failed = await bootRun().catch(() => ['all']);
        if (failed.length)
          setTimeout(() => bootRun(failed.includes('all') ? null : failed)
            .catch(() => {}), 22_000);
      }, 8_000);
    });
  },
  keyFor(channel) {
    const { channelId } = this.ctx;
    for (const key of ['intro', 'progress', 'bump'])
      if (channel.id === channelId(channel.guild, key)) return key;
    return null;
  },
  payloadFor(channel) {
    const { embed } = this.ctx;
    const key = this.keyFor(channel);
    if (key === 'bump')
      // Photo embed only: a single image embed, no text above it,
      // plus the one clickable Top.gg vote button under it.
      return { allowedMentions: { parse: [] },
        embeds: [embed('', '', { author: false,
          image: 'attachment://bump-sticky.webp' })],
        files: [bumpBannerFile()],
        components: this.ctx.buttons
          ? this.ctx.buttons([linkButton('Vote on Top.gg', TOPGG_VOTE_URL)])
          : [] };
    if (key === 'intro')
      // Photo embed only: a single image embed, nothing else.
      return { allowedMentions: { parse: [] },
        embeds: [embed('', '', { author: false,
          image: 'attachment://intro-sticky.webp' })],
        files: [introBannerFile()] };
    if (key === 'progress')
      // Photo embed only: a single image embed, nothing else.
      return { allowedMentions: { parse: [] },
        embeds: [embed('', '', { author: false,
          image: 'attachment://progress-sticky.webp' })],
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
    const key = this.keyFor(channel);
    // Content identity of the sticky as it should look now. The
    // saved entry ties it to the exact message id last verified.
    const hash = hashValue({ key, file: payload.files?.[0]?.name || '',
      vote: key === 'bump' ? TOPGG_VOTE_URL : '' });
    const cache = getBootCache(db);
    cache.sticky ??= {};
    const saved = cache.sticky[channel.id];
    let oldId = db.sticky[channel.id];
    // Fastest path: tracked sticky is still the bottom message,
    // its saved content hash matches what we would post, and a
    // history scan verified it within the cache TTL. Nothing to
    // fetch, edit or repost. Any mismatch falls through to the
    // full scan/edit/repost below.
    if (oldId && channel.lastMessageId === oldId &&
        saved?.msgId === oldId && saved?.hash === hash &&
        isFresh(saved?.scannedAt)) {
      this.lastRefreshAt[channel.id] = Date.now();
      return;
    }
    // Fast path: once this boot has history-scanned the channel (dedupe),
    // the tracked id is authoritative — no 50-message fetch per refresh.
    this.scanned ??= {};
    let scannedNow = false, foundMsg = null;
    if (!this.scanned[channel.id]) {
      const title = payload.embeds.map(e => e.data.title).find(Boolean);
      const hist = await channel.messages.fetch({ limit: 50 }).catch(() => null);
      if (hist) { this.scanned[channel.id] = true; scannedNow = true; }
      // The photo-only progress/bump stickies have no title, and
      // the old text+photo ones must still be found and replaced,
      // not left behind as duplicates: match old title or banner.
      foundMsg = hist?.find(m => m.author.id === client.user.id &&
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
            'intro-sticky.png', 'intro-sticky.webp'].includes(a.name)))) || null;
      oldId = foundMsg?.id || oldId;
    }
    const remember = (msgId) => {
      cache.sticky[channel.id] = { msgId, hash,
        scannedAt: scannedNow ? Date.now() : (saved?.scannedAt || 0) };
    };
    // Edit in place when the sticky is already the bottom message
    // (boot/content refresh); only repost when it must move to bottom.
    // Skip the edit entirely when the live message already carries
    // exactly this card (same file, bump button present) and the
    // saved hash matches — re-uploading the same image every
    // restart is the waste da asked to remove. A manually edited
    // or outdated sticky fails this check and gets edited as before.
    if (oldId && channel.lastMessageId === oldId) {
      const file = payload.files?.[0]?.name || '';
      const looksRight = foundMsg && foundMsg.id === oldId &&
        ([...(foundMsg.attachments?.values?.() || [])]
          .some(a => a.name === file) ||
         (foundMsg.embeds || []).some(e => e.image?.url?.includes(file))) &&
        (key !== 'bump' || (foundMsg.components || []).length >= 1);
      if (looksRight && saved?.msgId === oldId && saved?.hash === hash) {
        this.lastRefreshAt[channel.id] = Date.now();
        db.sticky[channel.id] = oldId; remember(oldId); save();
        return;
      }
      const old = foundMsg?.id === oldId ? foundMsg
        : await channel.messages.fetch(oldId).catch(() => null);
      if (old && await old.edit({ content: '', components: [],
          ...payload, components: payload.components || [],
          ...(payload.files ? { attachments: [] } : {}) })
          .then(() => true).catch(() => false)) {
        this.lastRefreshAt[channel.id] = Date.now();
        db.sticky[channel.id] = old.id; remember(old.id); save();
        return;
      }
    }
    const msg = await channel.send(payload).catch(() => null);
    if (!msg) return;
    this.lastRefreshAt[channel.id] = Date.now();
    db.sticky[channel.id] = msg.id; remember(msg.id); save();
    if (oldId && oldId !== msg.id) await channel.messages.delete(oldId).catch(() => {});
  },
  async onMessage() { return true; },
};
