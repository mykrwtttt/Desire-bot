// Owner-only control route for Brew (da, 2026-12-29).
// NOT the old AI chat system: no signals, no reading, no replies to
// members. Just three routes so Brew can reach da / post in Desire:
//   GET  /health  -> { ok, bot }            (no auth, liveness only)
//   POST /dm      -> REMOVED (da, 2026-12-29): no DM feature at all.
//   POST /send    -> message/embed in a Desire guild text channel.
// Auth: Authorization: Bearer <BREW_API_KEY> (host env, already set).
// No key in env = API stays off. Key is never logged.
// Body: { content } or { contents: [..] } and/or rich parts in the
//       SAME message (da, 2026-12-29: embed/image/buttons sab allow):
//       { embed: { title, description, fields, image, thumbnail, footer } }
//       { banner: true }  -> welcome banner image inside the embed
//       { buttons: [{ label, url }] }  (link buttons, https only)
// /send also takes { channel: "chat" } (config key/name) or
// { channelId: "..." } (must be a channel of the Desire guild).
import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { logger } from './logger.js';
import { EMBED_COLOR, AUTHOR } from './ui.js';
import { welcomeBannerFile, WELCOME_BANNER_URL } from './welcomeBanner.js';
import { finishPhotoVerdict } from '../modules/game.js';

const MAX_BODY = 32_768;
const MAX_PER_MIN = 30;

export function keyOk(header, key) {
  if (!key || typeof header !== 'string') return false;
  const given = header.startsWith('Bearer ') ? header.slice(7) : '';
  const a = Buffer.from(given), b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Normalise a request body into Discord message payloads, or throw
// a short reason. Mass mentions are impossible: allowedMentions
// parses nothing, so @everyone/@here/role pings render as text.
export function payloadsFrom(body) {
  if (!body || typeof body !== 'object') throw new Error('json body required');
  const texts = Array.isArray(body.contents) ? body.contents
    : body.content != null ? [body.content] : [];
  if (texts.length > 10) throw new Error('max 10 messages at once');
  const out = texts.map((t) => {
    const content = String(t ?? '').slice(0, 2000);
    if (!content.trim()) throw new Error('empty message');
    return { content, allowedMentions: { parse: [] } };
  });
  // Rich parts (embed / banner image / buttons) ride in the SAME
  // message as the first text, never a second repeating message.
  const rich = {};
  const e = body.embed || (body.banner ? {} : null);
  if (e) {
    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR) // one color everywhere (da)
      .setAuthor({ name: AUTHOR });
    if (e.title) embed.setTitle(String(e.title).slice(0, 256));
    if (e.description) embed.setDescription(String(e.description).slice(0, 4000));
    if (Array.isArray(e.fields) && e.fields.length)
      embed.addFields(e.fields.slice(0, 25).map((f) => ({
        name: String(f?.name ?? '-').slice(0, 256) || '-',
        value: String(f?.value ?? '-').slice(0, 1024) || '-',
        inline: !!f?.inline,
      })));
    const image = body.banner ? WELCOME_BANNER_URL
      : (e.image && /^https:\/\//.test(String(e.image)) ? String(e.image) : null);
    if (image) embed.setImage(image);
    if (e.thumbnail && /^https:\/\//.test(String(e.thumbnail)))
      embed.setThumbnail(String(e.thumbnail));
    if (e.footer) embed.setFooter({ text: String(e.footer).slice(0, 2048) });
    if (!e.title && !e.description && !e.fields?.length && !image)
      throw new Error('empty embed');
    rich.embeds = [embed];
    if (body.banner) rich.files = [welcomeBannerFile()];
  }
  if (Array.isArray(body.buttons) && body.buttons.length) {
    const btns = body.buttons.slice(0, 5).map((b) => {
      const url = String(b?.url ?? '');
      if (!/^https:\/\//.test(url)) throw new Error('button url must be https');
      return new ButtonBuilder()
        .setLabel(String(b?.label ?? 'Open').slice(0, 80) || 'Open')
        .setStyle(ButtonStyle.Link).setURL(url);
    });
    rich.components = [new ActionRowBuilder().addComponents(btns)];
  }
  if (Object.keys(rich).length) {
    if (out.length) Object.assign(out[0], rich);
    else out.push({ ...rich, allowedMentions: { parse: [] } });
  }
  if (!out.length) throw new Error('content or embed required');
  return out;
}

export function startOwnerApi(client, config, ctx) {
  const key = process.env.BREW_API_KEY || '';
  if (!key) { logger.info('owner-api', 'no BREW_API_KEY, API off');
    // Photo check needs this route; without it, it is not ready.
    logger.startupStep('ownerApi', process.env.BREW_PHOTO_CHECK !== '1');
    return null; }
  const port = Number(process.env.BREW_API_PORT || 3031) || 3031;
  let hits = [];
  const guild = () => client.guilds.cache.get(config.guildId) || null;

  const server = http.createServer(async (req, res) => {
    const send = (code, obj) => {
      res.writeHead(code, { 'content-type': 'application/json' });
      res.end(JSON.stringify(obj));
    };
    try {
      const path = new URL(req.url, 'http://x').pathname;
      if (req.method === 'GET' && path === '/latest') {
        const q = ctx.getDb().photoQueue || [];
        return send(200, { ok: true, seq: q.length ? q[q.length - 1].id : '0',
          at: q.length ? q[q.length - 1].at : 0, reason: q.length ? 'photo' : '' });
      }
      if (req.method === 'GET' && path === '/health')
        return send(200, { ok: true, bot: client.user?.tag || null });
      if (path === '/photo-queue' || path === '/photo-verdict') {
        if (!keyOk(req.headers.authorization, key))
          return send(401, { ok: false, error: 'unauthorized' });
        const db = ctx.getDb(); db.photoQueue = db.photoQueue || [];
        if (req.method === 'GET' && path === '/photo-queue')
          return send(200, { ok: true, queue: db.photoQueue });
        if (req.method === 'POST' && path === '/photo-verdict') {
          let raw = '';
          for await (const chunk of req) raw += chunk;
          const body = JSON.parse(raw || '{}');
          const item = db.photoQueue.find(q => q.id === body.id);
          if (!item) return send(404, { ok: false, error: 'not queued' });
          db.photoQueue = db.photoQueue.filter(q => q.id !== body.id);
          ctx.save();
          const g = guild();
          const ch = g?.channels.cache.get(item.channelId);
          const msg = ch ? await ch.messages.fetch(item.msgId).catch(() => null) : null;
          if (!msg) return send(200, { ok: true, gone: true });
          if (body.match) {
            // Tick the task Brew matched, whatever its proof
            // type (da, 2026-12-31): a help-task screenshot is
            // kind='server'/'help' with proof 'help-reply', and
            // it must tick from the progress photo too.
            const ticked = await finishPhotoVerdict(msg, ctx,
              { kind: body.kind || item.named, key: item.key,
                proofMeta: item.proofMeta });
            // Always react on a match (da, 2026-12-31): finishQuest
            // only reacts after a successful tick, so an already-
            // ticked / no-item-left proof got no reaction at all.
            await msg.react('✅').catch(() => {});
            logger.info('photo-check', ticked
              ? `Photo check passed for ${item.tag}. The task was ticked.`
              : `Photo check passed for ${item.tag}. The task was already ticked, so nothing changed.`);
            return send(200, { ok: true, ticked: !!ticked });
          }
          await msg.react('❌').catch(() => {});
          logger.info('photo-check',
            `Photo check did not pass for ${item.tag}. The task was not ticked.`);
          await msg.reply({ allowedMentions: { users: [item.userId] },
            content: `<@${item.userId}> ${String(body.reason || "this proof did not match today's quest task, so it did not count. Post a photo of today's task.").slice(0, 300)}` }).catch(() => {});
          return send(200, { ok: true, ticked: false });
        }
        return send(404, { ok: false, error: 'not found' });
      }
      if (req.method !== 'POST' || path !== '/send')
        return send(404, { ok: false, error: 'not found' });
      if (!keyOk(req.headers.authorization, key))
        return send(401, { ok: false, error: 'unauthorized' });
      const now = Date.now();
      hits = hits.filter((t) => now - t < 60_000);
      if (hits.length >= MAX_PER_MIN)
        return send(429, { ok: false, error: 'slow down' });
      hits.push(now);

      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > MAX_BODY) return send(413, { ok: false, error: 'body too large' });
      }
      const body = JSON.parse(raw || '{}');
      const payloads = payloadsFrom(body);
      const g = guild();
      if (!g) return send(503, { ok: false, error: 'guild not ready' });

      const target = body.channelId
        ? g.channels.cache.get(String(body.channelId))
        : ctx.channelOf(g, String(body.channel || 'chat'));
      if (!target?.isTextBased?.() || target.guild?.id !== g.id)
        return send(400, { ok: false, error: 'channel not found' });
      const ids = [];
      for (const p of payloads) ids.push((await target.send(p)).id);
      logger.info('owner-api', ids.length === 1
        ? 'One message was sent to the server.'
        : `${ids.length} messages were sent to the server.`);
      return send(200, { ok: true, ids });
    } catch (e) {
      logger.error('owner-api', 'A request could not be completed.', e.message);
      return send(400, { ok: false, error: String(e.message || e).slice(0, 200) });
    }
  });
  server.on('error', (e) => { logger.error('owner-api', 'listen fail', e.message);
    logger.startupStep('ownerApi', false); });
  server.listen(port, () => { logger.success('owner-api', `owner API listening on :${port}`);
    logger.startupStep('ownerApi', true); });
  return server;
}
