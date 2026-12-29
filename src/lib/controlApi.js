// Brew control API — password-protected HTTP API so Brew can operate the
// Desire bot directly (read chats, send/reply, roles, embeds) without
// opening Discord or using da's account. Enabled only when BREW_API_KEY
// is set in the environment (.env on the host). Never log the key.
import http from 'node:http';
import { EmbedBuilder } from 'discord.js';
import * as userDb from './userDb.js';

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

  // Simple signal system (da, 2026-12-29): purani conditions khatam.
  // Brew sirf in 4 scene me jagta hai, baaki kabhi reply ni:
  // 1) Naya member join kare -> signal; uske #chat messages pe bhi
  //    signal (2 ghante tak), taaki Brew uske saath baat me laga rahe.
  //    Wo ruk jaye/jaane lage to Brew ok bolke chhod de (skill rule).
  // 2) #chat bahut time se dead (3 ghante koi human message ni,
  //    din me) -> signal, Brew kisi ko mention karke baat shuru kare.
  // 3) Kisi ka hi/hello bina reply reh jaye (5 min) -> signal.
  // 4) Koi "brew"/"desire" likhe, bot ko @mention kare, ya bot ke
  //    message ko reply kare -> turant signal, bina limit.
  // /latest sirf seq+time+reason deta hai, content ni.
  const signal = { seq: 0, at: null, reason: null, userId: null };
  // Typing animation (da, 2026-12-29): signal trigger hote hi bot #chat
  // me typing dikhaye jab tak Brew reply na bheje, taaki 1-2 min ka wait
  // khaali na lage. Discord typing indicator 10 sec rehta hai; human
  // jaisa pattern random hai — kabhi continuous (7-9 sec me refresh),
  // kabhi ruk-ruk ke (12-16 sec, beech me 2-6 sec gayab, soch raha hai
  // jaisa). Reply /send ya /reply se jate hi band; max 2 min auto-band
  // (Brew reply na kare to typing latka na rahe). Token zero — sirf
  // Discord API call hai.
  let typingTimer = null;
  let typingUntil = 0;
  const stopTyping = () => { clearTimeout(typingTimer); typingTimer = null; typingUntil = 0; };
  const startTyping = () => {
    const ch = [...(guild()?.channels.cache.values() ?? [])]
      .find((c) => c.name === 'chat' && c.isTextBased());
    if (!ch?.sendTyping) return;
    typingUntil = Date.now() + 120000;
    if (typingTimer) return; // already chal raha hai, sirf time badha diya
    const rukRukKe = Math.random() < 0.5;
    const tick = () => {
      if (Date.now() > typingUntil) return stopTyping();
      ch.sendTyping().catch(() => {});
      const gap = rukRukKe ? 12000 + Math.random() * 4000 : 7000 + Math.random() * 2000;
      typingTimer = setTimeout(tick, gap);
      typingTimer.unref?.();
    };
    tick();
  };
  const fire = (reason, userId = null) => {
    signal.seq += 1; signal.at = new Date().toISOString(); signal.reason = reason;
    signal.userId = userId; // Brew sirf isi bande ki user file padhe
    startTyping();
  };
  const GREET = /^(hi+|hello+|hey+|yo+|hii+|namaste|good (morning|evening|night)|gm|gn)\b/i;
  const TRIGGER = /\b(brew+|desire)\b/i;
  const newMembers = new Map(); // memberId -> join time
  let lastChatAt = Date.now();
  let lastDeadFireAt = 0;
  let pendingHi = []; // {authorId, fireAt}
  setInterval(() => {
    const now = Date.now();
    const due = pendingHi.filter((p) => p.fireAt <= now);
    pendingHi = pendingHi.filter((p) => p.fireAt > now);
    if (due.length) { due.forEach((p) => userDb.markAlone(p.authorId)); fire('greeting-unanswered', due[0].authorId); }
    const h = (new Date().getUTCHours() + 5.5) % 24;
    if (h >= 8 && h < 23 && now - lastChatAt > 3 * 3600000 && now - lastDeadFireAt > 3 * 3600000) {
      lastDeadFireAt = now; fire('dead-chat');
    }
    for (const [id, t] of newMembers) if (now - t > 2 * 3600000) newMembers.delete(id);
  }, 30000).unref?.();
  client.on('guildMemberAdd', (mem) => {
    try {
      if (mem.guild.id !== config.guildId || mem.user.bot) return;
      userDb.touchUser(mem.user, mem);
      newMembers.set(mem.id, Date.now());
      fire('new-member-join', mem.id);
    } catch { /* signal kabhi bot na giraye */ }
  });
  client.on('messageCreate', async (m) => {
    try {
      if (m.author.bot || !m.guild || m.guildId !== config.guildId) return;
      userDb.recordMessage(m); // har channel se user file update (goal #intro se)
      if (m.channel?.name !== 'chat') return;
      lastChatAt = Date.now();
      // Kisi aur ne bol diya = hi ka jawab mil gaya, pending cancel
      pendingHi = pendingHi.filter((p) => p.authorId === m.author.id);
      const text = (m.content || '').trim();
      let replyToBot = false;
      if (m.reference?.messageId) {
        const ref = await m.channel.messages.fetch(m.reference.messageId).catch(() => null);
        replyToBot = ref?.author?.id === client.user.id;
      }
      if (TRIGGER.test(text)) fire('trigger-word', m.author.id);
      else if (m.mentions.has(client.user)) fire('mention', m.author.id);
      else if (replyToBot) fire('reply-to-bot', m.author.id);
      else if (newMembers.has(m.author.id)) fire('new-member-chat', m.author.id);
      else if (GREET.test(text)) {
        pendingHi = pendingHi.filter((p) => p.authorId !== m.author.id);
        pendingHi.push({ authorId: m.author.id, fireAt: Date.now() + 300000 });
      }
    } catch { /* signal kabhi bot na giraye */ }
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

      if (req.method === 'GET' && url.pathname === '/users') {
        return json(res, 200, userDb.listUsers());
      }
      if (req.method === 'GET' && url.pathname === '/user') {
        const r = userDb.getUser(url.searchParams.get('id') || url.searchParams.get('name'));
        return r ? json(res, 200, r) : json(res, 404, { error: 'user not found' });
      }
      if (req.method === 'POST' && url.pathname === '/user') {
        const r = userDb.updateUser(body.id || body.name, body);
        return r ? json(res, 200, r) : json(res, 404, { error: 'user not found' });
      }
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
        if (ch.name === 'chat') stopTyping(); // reply gaya, typing band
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
