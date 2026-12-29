// Brew control API — password-protected HTTP API so Brew can operate the
// Desire bot directly (read chats, send/reply, roles, embeds) without
// opening Discord or using da's account. Enabled only when BREW_API_KEY
// is set in the environment (.env on the host). Never log the key.
import http from 'node:http';
import { EmbedBuilder } from 'discord.js';

const json = (res, code, obj) => {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(JSON.stringify(obj));
};
const readBody = (req) => new Promise((resolve) => {
  let d = ''; req.on('data', (c) => { d += c; if (d.length > 1e6) req.destroy(); });
  req.on('end', () => { try { resolve(JSON.parse(d || '{}')); } catch { resolve({}); } });
});
const msgView = (m) => ({
  id: m.id, channelId: m.channelId,
  author: { id: m.author.id, name: m.author.username, bot: m.author.bot },
  content: m.content, createdAt: m.createdAt.toISOString(),
  attachments: [...m.attachments.values()].map((a) => a.url),
});

export function startControlApi(client, config) {
  const key = process.env.BREW_API_KEY;
  if (!key) { console.log('control API off (BREW_API_KEY not set)'); return null; }
  const port = Number(process.env.PORT || process.env.BREW_API_PORT || 3031);
  const guild = () => client.guilds.cache.get(config.guildId);

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      if (url.pathname === '/health') return json(res, 200, { ok: true, bot: client.user?.tag ?? null });
      if (req.headers.authorization !== `Bearer ${key}`) return json(res, 401, { error: 'unauthorized' });
      const g = guild();
      if (!g) return json(res, 503, { error: 'guild not ready' });
      const body = req.method === 'POST' ? await readBody(req) : {};

      if (req.method === 'GET' && url.pathname === '/channels') {
        return json(res, 200, [...g.channels.cache.values()].map((c) => ({
          id: c.id, name: c.name, type: c.type, parentId: c.parentId ?? null })));
      }
      if (req.method === 'GET' && url.pathname === '/members') {
        const members = await g.members.fetch();
        return json(res, 200, [...members.values()].map((m) => ({
          id: m.id, name: m.user.username, displayName: m.displayName, bot: m.user.bot,
          roles: [...m.roles.cache.values()].map((r) => r.name),
          joinedAt: m.joinedAt?.toISOString() ?? null })));
      }
      if (req.method === 'GET' && url.pathname === '/messages') {
        const ch = g.channels.cache.get(url.searchParams.get('channel'));
        if (!ch?.isTextBased()) return json(res, 404, { error: 'channel not found' });
        const limit = Math.min(Number(url.searchParams.get('limit') || 50), 100);
        const msgs = await ch.messages.fetch({ limit });
        return json(res, 200, [...msgs.values()].reverse().map(msgView));
      }
      if (req.method === 'POST' && (url.pathname === '/send' || url.pathname === '/reply')) {
        const ch = g.channels.cache.get(body.channelId);
        if (!ch?.isTextBased()) return json(res, 404, { error: 'channel not found' });
        const payload = {};
        if (body.content) payload.content = String(body.content).slice(0, 2000);
        if (body.embed) payload.embeds = [new EmbedBuilder(body.embed)];
        // Only ping users explicitly named in body.mentions — never mass ping.
        payload.allowedMentions = { users: Array.isArray(body.mentions) ? body.mentions : [], parse: [] };
        let sent;
        if (url.pathname === '/reply' && body.messageId) {
          const target = await ch.messages.fetch(body.messageId);
          sent = await target.reply(payload);
        } else sent = await ch.send(payload);
        return json(res, 200, msgView(sent));
      }
      if (req.method === 'POST' && url.pathname === '/dm') {
        const user = await client.users.fetch(body.userId);
        const sent = await user.send(String(body.content || '').slice(0, 2000));
        return json(res, 200, msgView(sent));
      }
      if (req.method === 'POST' && url.pathname === '/react') {
        const ch = g.channels.cache.get(body.channelId);
        const m = await ch.messages.fetch(body.messageId);
        await m.react(body.emoji);
        return json(res, 200, { ok: true });
      }
      if (req.method === 'POST' && url.pathname === '/role') {
        const member = await g.members.fetch(body.userId);
        if (body.action === 'remove') await member.roles.remove(body.roleId);
        else await member.roles.add(body.roleId);
        return json(res, 200, { ok: true });
      }
      return json(res, 404, { error: 'unknown route' });
    } catch (e) { return json(res, 500, { error: e.message }); }
  });
  server.listen(port, () => console.log(`control API listening on :${port}`));
  return server;
}
