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

  // Smart conditions signal (da, 2026-12-29): token bachana hai, par
  // server active bhi rahe. Bot khud conditions check karta hai —
  // Brew ko signal tabhi jata hai jab sach me reply chahiye:
  //  1. bot ko mention        -> turant
  //  2. help manga            -> 1 min me koi human na bole to
  //  3. sawaal bina jawab     -> 3 min akela rahe to
  //  4. hi/hello              -> 5 min me kisi ne reply ni kiya to
  //  5. naya banda akela      -> pehla message, 3 min koi na bole to
  //  6. baat ruk gayi         -> quiet chat me akela message, 5 min
  //  7. progress photo        -> 10 min koi react/reply ni to
  // Jo condition match na ho, signal hi ni jata. Humans aapas me
  // flow me baat kar rahe hon to sab pending cancel. @mention zaroori ni.
  // bump/lvl/intro/news/rules/cmds automatic ni, sirf #chat (+progress photo).
  // /latest public hai par sirf seq+time+reason, content ni.
  const signal = { seq: 0, at: null, reason: null };
  let lastSignalAt = 0;
  const fire = (reason) => {
    const now = Date.now();
    if (now - lastSignalAt < 120000 && reason !== 'help' && reason !== 'mention') return;
    lastSignalAt = now;
    signal.seq += 1; signal.at = new Date(now).toISOString(); signal.reason = reason;
  };
  const HELP = /\b(help|madad|stuck|samajh ni|samajh nahi|kaise|how do|how to|kya karu|kya karun|advice|suggest|koi hai|anyone)\b/i;
  const GREET = /^(hi+|hello+|hey+|yo+|hii+|namaste|good (morning|evening|night)|gm|gn)\b/i;
  const seenAuthors = new Set();
  let pending = []; // {authorId, channel, reason, fireAt}
  let recent = [];
  const arm = (m, reason, delayMs) => {
    pending = pending.filter((p) => !(p.authorId === m.author.id && p.channel === m.channel.name));
    pending.push({ authorId: m.author.id, channel: m.channel.name, reason, fireAt: Date.now() + delayMs });
  };
  setInterval(() => {
    const now = Date.now();
    const due = pending.filter((p) => p.fireAt <= now);
    pending = pending.filter((p) => p.fireAt > now);
    if (due.length) fire(due[0].reason);
  }, 30000).unref?.();
  client.on('messageCreate', (m) => {
    try {
      if (m.author.bot || !m.guild || m.guildId !== config.guildId) return;
      const ch = m.channel?.name;
      if (ch !== 'chat' && ch !== 'progress') return;
      const now = Date.now();
      // Kisi aur human ne bol diya = purane pending cancel (jawab mil gaya)
      pending = pending.filter((p) => p.authorId === m.author.id || p.channel !== ch);
      if (ch === 'progress') {
        if (m.attachments.size > 0) arm(m, 'progress-photo', 600000);
        return;
      }
      recent = recent.filter((r) => now - r.t < 180000);
      const others = new Set(recent.filter((r) => r.authorId !== m.author.id).map((r) => r.authorId));
      const flowing = others.size >= 2;
      const isNew = !seenAuthors.has(m.author.id);
      seenAuthors.add(m.author.id);
      const text = (m.content || '').trim();
      if (m.mentions.has(client.user)) fire('mention');
      else if (HELP.test(text)) arm(m, 'help', 60000);
      else if (text.includes('?')) arm(m, 'question-unanswered', 180000);
      else if (GREET.test(text)) arm(m, 'greeting-unanswered', 300000);
      else if (isNew && !flowing) arm(m, 'new-member-alone', 180000);
      else if (!flowing && recent.length === 0) arm(m, 'quiet-chat', 300000);
      recent.push({ t: now, authorId: m.author.id });
    } catch { /* signal kabhi bot na giraye */ }
  });
  client.on('messageReactionAdd', (r, user) => {
    try {
      if (user.bot) return;
      if (r.message.channel?.name === 'progress')
        pending = pending.filter((p) => p.reason !== 'progress-photo');
    } catch { /* ignore */ }
  });

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      if (url.pathname === '/health') return json(res, 200, { ok: true, bot: client.user?.tag ?? null });
      if (url.pathname === '/latest') return json(res, 200, signal);
      if (req.headers.authorization !== `Bearer ${key}`) return json(res, 401, { error: 'unauthorized' });
      const g = client.guilds.cache.get(url.searchParams.get('guild')) || guild();
      if (!g) return json(res, 503, { error: 'guild not ready' });
      const body = req.method === 'POST' ? await readBody(req) : {};

      if (req.method === 'GET' && url.pathname === '/guilds') {
        return json(res, 200, [...client.guilds.cache.values()].map((x) => ({
          id: x.id, name: x.name, memberCount: x.memberCount })));
      }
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
        const before = url.searchParams.get('before') || undefined;
        const msgs = await ch.messages.fetch({ limit, before });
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
