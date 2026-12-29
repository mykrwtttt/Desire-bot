// Owner-only control route for Brew (da, 2026-12-29).
// NOT the old AI chat system: no signals, no reading, no replies to
// members. Just three routes so Brew can reach da / post in Desire:
//   GET  /health  -> { ok, bot }            (no auth, liveness only)
//   POST /dm      -> DM to the guild OWNER only. Any userId in the
//                    body is ignored on purpose: nobody else can be
//                    DM'd through this, ever.
//   POST /send    -> message/embed in a Desire guild text channel.
// Auth: Authorization: Bearer <BREW_API_KEY> (host env, already set).
// No key in env = API stays off. Key is never logged.
// Body: { content } or { contents: [..] } and/or
//       { embed: { title, description, fields: [{name,value}] } }
// /send also takes { channel: "chat" } (config key/name) or
// { channelId: "..." } (must be a channel of the Desire guild).
import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { EmbedBuilder } from 'discord.js';
import { logger } from './logger.js';
import { EMBED_COLOR, AUTHOR } from './ui.js';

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
  if (!body || typeof body !== 'object') throw new Error('body json chahiye');
  const texts = Array.isArray(body.contents) ? body.contents
    : body.content != null ? [body.content] : [];
  if (texts.length > 10) throw new Error('max 10 messages ek baar me');
  const out = texts.map((t) => {
    const content = String(t ?? '').slice(0, 2000);
    if (!content.trim()) throw new Error('khali message ni');
    return { content, allowedMentions: { parse: [] } };
  });
  if (body.embed) {
    const e = body.embed;
    const embed = new EmbedBuilder().setColor(EMBED_COLOR)
      .setAuthor({ name: AUTHOR });
    if (e.title) embed.setTitle(String(e.title).slice(0, 256));
    if (e.description) embed.setDescription(String(e.description).slice(0, 4000));
    if (Array.isArray(e.fields) && e.fields.length)
      embed.addFields(e.fields.slice(0, 25).map((f) => ({
        name: String(f?.name ?? '-').slice(0, 256) || '-',
        value: String(f?.value ?? '-').slice(0, 1024) || '-',
        inline: !!f?.inline,
      })));
    if (!e.title && !e.description && !e.fields?.length)
      throw new Error('embed khali hai');
    out.push({ embeds: [embed], allowedMentions: { parse: [] } });
  }
  if (!out.length) throw new Error('content ya embed chahiye');
  return out;
}

export function startOwnerApi(client, config, ctx) {
  const key = process.env.BREW_API_KEY || '';
  if (!key) { logger.info('owner-api', 'BREW_API_KEY ni hai, API band'); return null; }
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
      if (req.method === 'GET' && path === '/health')
        return send(200, { ok: true, bot: client.user?.tag || null });
      if (req.method !== 'POST' || !['/dm', '/send'].includes(path))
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
        if (raw.length > MAX_BODY) return send(413, { ok: false, error: 'body bada hai' });
      }
      const body = JSON.parse(raw || '{}');
      const payloads = payloadsFrom(body);
      const g = guild();
      if (!g) return send(503, { ok: false, error: 'guild ready ni' });

      let target;
      if (path === '/dm') {
        // Owner only, hardcoded: config owner or guild owner (da).
        const ownerId = config.ownerId || g.ownerId;
        target = await client.users.fetch(ownerId).catch(() => null);
        if (!target) return send(503, { ok: false, error: 'owner ni mila' });
      } else {
        target = body.channelId
          ? g.channels.cache.get(String(body.channelId))
          : ctx.channelOf(g, String(body.channel || 'chat'));
        if (!target?.isTextBased?.() || target.guild?.id !== g.id)
          return send(400, { ok: false, error: 'channel ni mila' });
      }
      const ids = [];
      for (const p of payloads) ids.push((await target.send(p)).id);
      logger.info('owner-api', `${path} bheja`, `${ids.length} message`);
      return send(200, { ok: true, ids });
    } catch (e) {
      logger.error('owner-api', 'request fail', e.message);
      return send(400, { ok: false, error: String(e.message || e).slice(0, 200) });
    }
  });
  server.on('error', (e) => logger.error('owner-api', 'listen fail', e.message));
  server.listen(port, () => logger.success('owner-api', `owner API listening on :${port}`));
  return server;
}
