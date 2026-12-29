import { Events } from 'discord.js';
import { stickyShouldRepost, STICKY_MIN_INTERVAL_MS } from '../lib/moderation.js';
import { BUMP_STICKY_TEXT, BUMP_STICKY_TITLE } from '../config.js';
import { progressStickyCardPng } from '../lib/playerCard.js';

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
export const PROGRESS_STICKY_LAST_LINE =
  'Check /streak to show your streak and /leaderboard to see the leaderboard.';
// Saved progress sticky must never override the exact final line. Older
// saved text (e.g. ending in 'Casual photos go to #chat...') is rejected
// outright so the current default below is used instead.
export const cleanProgressText = (t) => {
  const text = cleanText(t)?.trim();
  // Saved text from before the real-proof banner (2026-12-30) has
  // no fake-proof rule, so it must not override the new default.
  return text && text.endsWith(PROGRESS_STICKY_LAST_LINE) &&
    /fake proof/i.test(text) &&
    !/Casual photos|Post daily: Day 1|Check \/streak show/.test(text) ? text : '';
};
// Progress banner (purple quest frame) rendered once per boot and
// reused on every sticky refresh; the message still edits/reposts
// in place exactly like the other stickies, never duplicated.
let progressBanner = null;
const progressBannerFile = () => ({
  attachment: progressBanner ??= progressStickyCardPng(),
  name: 'progress-sticky.png' });
const TITLES = {
  intro: 'introduce yourself',
  progress: 'your daily progress',
  promotion: 'promotion',
};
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
      return { allowedMentions: { parse: [] }, embeds: [embed(cleanText(config.stickyBumpTitle) || BUMP_STICKY_TITLE,
        cleanText(config.stickyBumpText) || BUMP_STICKY_TEXT)] };
    if (key === 'intro')
      return { allowedMentions: { parse: [] }, embeds: [embed(TITLES.intro, cleanText(config.stickyIntroText) ||
        `${SEP}\n\nNew here? Say hello and introduce yourself.\n\n${SEP}\n\n` +
        `👋 **Your name** — what should we call you?\n\n` +
        `🎯 **Your goal** — study, fitness, habits, anything\n\n` +
        `🧩 **Current problem** — where are you stuck right now?\n\n${SEP}\n\n` +
        `Intros only here. hi/hello and discussion → #chat. No links — links only in #promotion.\n` +
        `Small mistakes are fine. Repeated rule-breaking will get action.\n\n${SEP}`)] };
    if (key === 'promotion')
      return { allowedMentions: { parse: [] }, embeds: [embed(TITLES.promotion,
        `${SEP}\n\nShare your server, social or project link here.\n\n${SEP}\n\n` +
        `📣 **Links belong here only** — links in every other channel are removed.\n\n` +
        `🕐 **One post every 24 hours** — edit your post if something changes.\n\n` +
        `🤝 **One post per project** — no repeat spam, scams, NSFW or fake giveaways.\n\n` +
        `🔕 **No mass mentions** — do not ping everyone, here or roles.\n\n${SEP}\n\n` +
        `Staff may remove posts that break these rules.`)] };
    if (key === 'progress')
      // Banner embed first (purple frame, REAL PROOF ONLY), then
      // the full rule in plain English under it (da, 2026-12-30).
      return { allowedMentions: { parse: [] },
        embeds: [
          embed('', '', { author: false,
            image: 'attachment://progress-sticky.png' }),
          embed(TITLES.progress, cleanProgressText(config.stickyProgressText) ||
            `${SEP}\n\nPost real proof of today's work here — your own photo, taken today, however small.\n\n${SEP}\n\n` +
            `📸 **Real proof only** — workout, study desk, food, setup, goal done\n\n` +
            `✅ **One photo per task** — each quest task needs its own proof photo. No proof, no XP\n\n` +
            `🤝 **Support others** — react and reply to real work, small wins count too\n\n${SEP}\n\n` +
            `⚠️ **Fake proof = punishment** — old, copied, edited or someone else's photo does not count. Your XP and rank will go down, quest rewards will be removed, and staff can warn or timeout you. Repeat cheating can get you banned.\n\n${SEP}\n\n` +
            `${PROGRESS_STICKY_LAST_LINE}`),
        ],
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
      oldId = hist?.find(m => m.author.id === client.user.id &&
        m.embeds.some(e =>
          [title, `🤍 ${title}`, `📸 ${title}`].includes(e.title)))?.id
        || oldId;
    }
    // Edit in place when the sticky is already the bottom message
    // (boot/content refresh); only repost when it must move to bottom.
    if (oldId && channel.lastMessageId === oldId) {
      const old = await channel.messages.fetch(oldId).catch(() => null);
      if (old && await old.edit(payload.files
          ? { ...payload, attachments: [] } : payload)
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
