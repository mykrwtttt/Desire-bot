import { Events } from 'discord.js';

// Rules embed: the bot itself posts + pins it in #rules on boot if missing.
// Idempotent: tracked message id in data, else history/pin scan for own
// rules embed. Existing embed is edited to current text, never duplicated.
export const RULES_TITLE = 'Read this first';
const LEGACY_TITLES = [RULES_TITLE, 'Desire — read this first', '🤍 Desire — read this first'];
export const rulesText = (SEP) =>
  `Desire: a really clean and well-managed server, made so you can just focus on yourself and not worry about anything else.\n\n${SEP}\n\n` +
  `**What we offer**\n\n` +
  `🔔 Daily goals — set one small goal in the morning, tell us at night how it went.\n\n` +
  `🎧 Silent focus — voice channel where everyone works quietly together.\n\n` +
  `🆘 Help whenever you need it — dedicated channels for help, advice and second opinions.\n\n` +
  `📚 Free resources — guides, lessons and useful things shared by members.\n\n` +
  `🤝 Find your buddy — grow together with someone on the same path.\n\n` +
  `📸 Daily progress — share wins and progress pics.\n\n${SEP}\n\n` +
  `**Rules**\n\n` +
  `1. Be kind. No abuse, hate or drama.\n\n` +
  `2. No spam, no ads, no invite links.\n\n` +
  `3. Commands only in #cmds (bump only in #bump).\n\n` +
  `4. Keep channels on topic — intros in #intro, progress in #progress.\n\n` +
  `5. No NSFW. Keep it clean for everyone.\n\n` +
  `6. Need help or want to report? Use \`/report\` in #cmds.\n\n${SEP}\n\n` +
  `Small mistakes are fine. Repeated rule-breaking will get action.\n` +
  `Get a little better every day.`;

async function ensureRules(guild, ctx) {
  const ch = ctx.channelOf(guild, 'rules');
  if (!ch?.isTextBased()) return;
  const db = ctx.getDb(); db.rules ??= {};
  // No author line (server name), no banner image. Same tracked
  // message is edited in place on every boot — never delete + repost.
  const payload = { embeds: [ctx.embed(RULES_TITLE, rulesText(ctx.SEP), { author: false })] };
  let msg = db.rules[guild.id]
    ? await ch.messages.fetch(db.rules[guild.id]).catch(() => null) : null;
  if (!msg) {
    const pins = await ch.messages.fetchPins().catch(() => null);
    msg = pins?.items?.map(i => i.message).find(m =>
      m.author.id === ctx.client.user.id && LEGACY_TITLES.includes(m.embeds[0]?.title)) || null;
  }
  if (!msg) {
    const hist = await ch.messages.fetch({ limit: 50 }).catch(() => null);
    msg = hist?.find(m => m.author.id === ctx.client.user.id &&
      LEGACY_TITLES.includes(m.embeds[0]?.title)) || null;
  }
  if (msg) {
    await msg.edit(payload).catch(() => {});
    if (!msg.pinned) await msg.pin().catch(() => {});
  } else {
    msg = await ch.send(payload).catch(() => null);
    if (msg) await msg.pin().catch(() => {});
  }
  if (msg) { db.rules[guild.id] = msg.id; ctx.save(); }
  // Cleanup: old duplicate rules/banner embeds (e.g. Discohook era with a
  // banner image) are removed; the tracked rules message itself is only
  // ever edited, never deleted.
  const hist = await ch.messages.fetch({ limit: 50 }).catch(() => null);
  for (const m of hist?.values() ?? []) {
    if (msg && m.id === msg.id) continue;
    const e = m.embeds[0];
    if (e && (m.author.bot || m.webhookId) &&
        (LEGACY_TITLES.includes(e.title) || /rules/i.test(e.title || '')))
      await m.delete().catch(() => {});
  }
}
export default {
  name: 'rules',
  register(ctx) {
    ctx.client.once(Events.ClientReady, (c) => {
      // After bootsetup creates/fixes #rules.
      setTimeout(async () => {
        const guild = c.guilds.cache.get(ctx.config.guildId) || c.guilds.cache.first();
        if (guild && ctx.isEnabled('rules'))
          await ensureRules(guild, ctx).catch(e => console.error('rules:', e.message));
      }, 12_000);
    });
    ctx.client.on(Events.GuildCreate, (g) =>
      setTimeout(() => ensureRules(g, ctx).catch(() => {}), 12_000));
  },
};
