// Brew control API — password-protected HTTP API so Brew can operate the
// Desire bot directly (read chats, send/reply, roles, embeds) without
// opening Discord or using da's account. Enabled only when BREW_API_KEY
// is set in the environment (.env on the host). Never log the key.
import http from 'node:http';
import { readFileSync, mkdirSync } from 'node:fs';
import { writeFile, rename, mkdir } from 'node:fs/promises';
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
  // Kisne kisko bola — Brew hallucinate na kare (da, 2026-12-29).
  replyTo: m.reference?.messageId ? {
    messageId: m.reference.messageId,
    authorId: m.mentions?.repliedUser?.id ?? null,
    author: m.mentions?.repliedUser?.username ?? null,
  } : null,
  mentions: [...(m.mentions?.users?.keys() ?? [])],
});

export function startControlApi(client, config) {
  const key = process.env.BREW_API_KEY;
  if (!key) { console.log('control API off (BREW_API_KEY not set)'); return null; }
  const port = Number(process.env.PORT || process.env.BREW_API_PORT || 3031);
  const guild = () => client.guilds.cache.get(config.guildId);

  // Simple signal system (da, 2026-12-29): AI chat wala baaki sab
  // hata diya. Brew sirf in 2 scene me jagta hai:
  // 1) Naya member join kare -> turant signal, koi wait/restriction
  //    ni. Uske har #chat message pe bhi turant signal (jab tak wo
  //    baat kar raha hai; 2 ghante uski chuppi pe session khatam),
  //    taaki Brew uske saath baat me laga rahe. Wo ruk jaye/jaane
  //    lage to Brew ok bolke chhod de (skill rule).
  // 2) Server inactive/dead ho (#chat me 45 min koi human message
  //    ni, din me 8 AM-11 PM IST) -> signal, Brew aakar kisi ko
  //    mention karke baat shuru kare. Revive brain (da, 2026-12-29):
  //    chat dead rahe to baar-baar message ni — din me max 2 revive
  //    try. Pehli 45 min dead pe, dusri pehli ke kam-se-kam 4 ghante
  //    baad (tab bhi dead ho tabhi, dusra banda/angle), fir us din
  //    poori chup. Human baat shuru ho jaye tab bhi din ka count
  //    reset ni hota — cap din ka hai, dead-spell ka ni.
  //    Revive ke 3 ghante ke andar koi reply kare to Brew usse baat
  //    kare jitna ho sake (session, 2 ghante chuppi pe khatam); wo
  //    jaaye to jaane de. Reply na aaye to shant — agle din ki try
  //    agle din. Dusra human flow me aa jaye to session band, Brew
  //    beech me ni ghusta.
  // @Desire mention (da, 2026-12-29 wapas): koi bot ko @mention
  // kare to turant signal, bina wait. Baaki trigger word /
  // reply-to-bot / hi-unanswered — gaya.
  // /latest sirf seq+time+reason deta hai, content ni (public hai).
  // Speed (2026-12-29): Brew ko signal ke baad messages+user alag-alag
  // padhna padta tha — wahi delay+token tha. Ab authenticated GET
  // /context ek hi call me sab deta hai: signal, #chat ke last 8
  // message (slim), bande ki short memory, dead-chat pe mention
  // suggestion. Recent chat memory me rakha hai, Discord fetch ni.
  const signal = { seq: 0, at: null, reason: null, userId: null, messageId: null, channelId: null, test: false };
  const recentChat = []; // {id, author, authorId, bot, content, at}
  let chatCh = null;
  const chatChannel = () => {
    if (chatCh) return chatCh;
    chatCh = [...(guild()?.channels.cache.values() ?? [])]
      .find((c) => c.name === 'chat' && c.isTextBased()) ?? null;
    return chatCh;
  };
  // Typing animation (da, 2026-12-29): signal trigger hote hi bot #chat
  // me typing dikhaye jab tak Brew reply na bheje, taaki 1-2 min ka wait
  // khaali na lage. Discord typing indicator 10 sec rehta hai; human
  // jaisa pattern random hai — kabhi continuous (7-9 sec me refresh),
  // 
  // jaisa). Reply /send ya /reply se jate hi band; max 2 min auto-band
  // (Brew reply na kare to typing latka na rahe). Token zero — sirf
  // Discord API call hai.
  let typingTimer = null;
  let typingUntil = 0;
  const stopTyping = () => { clearTimeout(typingTimer); typingTimer = null; typingUntil = 0; };
  const startTyping = () => {
    const ch = chatChannel();
    if (!ch?.sendTyping) return;
    typingUntil = Date.now() + 120000;
    if (typingTimer) return; // already chal raha hai, sirf time badha diya
    const tick = () => {
      if (Date.now() > typingUntil) return stopTyping();
      ch.sendTyping().catch(() => {});
      const gap = 8000; // continuous — ruk-ruk ke wala fake delay gaya
      typingTimer = setTimeout(tick, gap);
      typingTimer.unref?.();
    };
    tick();
  };
  const fire = (reason, userId = null, msg = null, test = false) => {
    // Koi coalesce/wait ni (da rule) — har signal turant.
    const now = Date.now();
    signal.seq += 1; signal.at = new Date(now).toISOString(); signal.reason = reason;
    signal.test = test;
    signal.userId = userId; // Brew sirf isi bande ki user file padhe
    signal.messageId = msg?.id ?? null;
    signal.channelId = msg?.channelId ?? chatChannel()?.id ?? null;
    startTyping();
  };
  const newMembers = new Map(); // memberId -> uski last activity time
  // Test session (da, 2026-12-29): /welcome-test pe bot ko lage naya
  // banda aaya hai — welcome embed module bhejta hai, signal yaha se
  // jata hai taaki Brew asli naye bande jaisi baat kare. Conversation
  // ki koi time limit ni — jitni ho sake utni chale; session sirf
  // 2 ghante ki chuppi pe khatam hota hai, har message pe refresh.
  const testSessions = new Map(); // memberId -> expiresAt
  let lastChatAt = Date.now();
  // Revive state host pe persist — restart pe count reset hoke din me
  // 2 se zyada revive na ho jayein. data/ tarball se delete ni hota.
  const REVIVE_FILE = process.env.REVIVE_FILE || 'data/revive.json';
  const istDay = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  let revive = { day: istDay(), count: 0, lastAt: 0 };
  try {
    mkdirSync('data', { recursive: true });
    const saved = JSON.parse(readFileSync(REVIVE_FILE, 'utf8'));
    if (saved?.day === revive.day) revive = { day: saved.day,
      count: Math.min(Number(saved.count) || 0, 2), lastAt: Number(saved.lastAt) || 0 };
  } catch { /* pehli baar / kharab file — fresh count */ }
  let reviveSession = null; // {userId, expiresAt} — revive pe reply karne wala
  const saveRevive = async () => {
    try {
      await mkdir('data', { recursive: true });
      await writeFile(REVIVE_FILE + '.tmp', JSON.stringify(revive));
      await rename(REVIVE_FILE + '.tmp', REVIVE_FILE);
    } catch { /* revive state save fail bot na giraye */ }
  };
  setInterval(() => {
    const now = Date.now();
    const h = (new Date().getUTCHours() + 5.5) % 24;
    if (revive.day !== istDay()) { revive = { day: istDay(), count: 0, lastAt: 0 }; saveRevive(); }
    // Dusri try pehli se bahut zyada gap (4 ghante) ke baad hi;
    // 2 ho gayi to us din chup, chat kitni bhi dead rahe.
    const gap = revive.count === 0 ? 0 : 4 * 3600000;
    if (h >= 8 && h < 23 && now - lastChatAt > 45 * 60000 &&
        revive.count < 2 && now - revive.lastAt > gap) {
      revive.count += 1; revive.lastAt = now; saveRevive();
      fire('dead-chat');
    }
    if (reviveSession && now > reviveSession.expiresAt) reviveSession = null;
    for (const [id, t] of newMembers) if (now - t > 2 * 3600000) newMembers.delete(id);
    for (const [id, t] of testSessions) if (now > t) testSessions.delete(id);
  }, 5000).unref?.();
  client.on('guildMemberAdd', (mem) => {
    try {
      if (mem.guild.id !== config.guildId || mem.user.bot) return;
      userDb.touchUser(mem.user, mem);
      newMembers.set(mem.id, Date.now());
      fire('new-member-join', mem.id);
    } catch { /* signal kabhi bot na giraye */ }
  });
  client.on('interactionCreate', (i) => {
    try {
      if (!i.isChatInputCommand?.() || i.commandName !== 'welcome-test') return;
      if (i.guildId !== config.guildId) return;
      // Sirf owner/admin — command module bhi admin-only hai.
      const isAdmin = i.user.id === i.guild?.ownerId ||
        i.member?.permissions?.has?.('Administrator');
      if (!isAdmin) return;
      const target = i.options.getMember('user') || i.member;
      if (!target || target.user.bot) return;
      userDb.touchUser(target.user, target);
      testSessions.set(target.id, Date.now() + 2 * 3600000);
      fire('new-member-join', target.id, null, true);
    } catch { /* signal kabhi bot na giraye */ }
  });
  client.on('messageCreate', async (m) => {
    try {
      if (!m.guild || m.guildId !== config.guildId) return;
      if (m.channel?.name === 'chat') {
        recentChat.push({ id: m.id, author: m.author.username, authorId: m.author.id,
          bot: m.author.bot, content: (m.content || '').slice(0, 240),
          at: m.createdAt.toISOString(),
          // Kisne kisko bola pakka dikhe — hallucinate ni (da, 2026-12-29).
          replyTo: m.reference?.messageId ? {
            messageId: m.reference.messageId,
            authorId: m.mentions?.repliedUser?.id ?? null,
            author: m.mentions?.repliedUser?.username ?? null,
          } : null,
          mentions: [...(m.mentions?.users?.keys() ?? [])] });
        if (recentChat.length > 5) recentChat.shift();
      }
      if (m.author.bot) return;
      userDb.recordMessage(m); // short memory update, message text save ni hota
      // Hallucinate fix (da, 2026-12-29): da ne Aarush ko reply
      // karke "wait ruk" bola, bot ne apne liye samajh ke reply kar
      // diya. Wajah: session (mention/test/new-member/revive) khula
      // ho to bande ka HAR #chat message signal bhejta tha, chahe
      // wo kisi aur ko reply kar raha ho. Ab pakka rule:
      // message kisi aur ke message ka reply hai -> wo usi bande
      // ke liye hai, bot ke liye ni. Signal bilkul ni jayega,
      // session ho ya na ho. Sirf do case bot ke hain:
      // 1) reply bot ke APNE message id pe ho (author id check),
      // 2) text me saaf @Desire mention likha ho.
      // Dhyaan: reply-ping se mentions.users me replied banda aa
      // jata hai, isliye mention sirf content ke <@id> se check
      // karo, mentions list se ni.
      const botId = client.user?.id;
      const explicitMention = botId &&
        (m.content || '').includes(`<@${botId}>`);
      if (botId && m.reference?.messageId && !explicitMention) {
        // repliedUser cache se mil jata hai; na mile to fetch.
        let refAuthorId = m.mentions?.repliedUser?.id ?? null;
        if (!refAuthorId) {
          const ref = await m.channel.messages
            .fetch(m.reference.messageId).catch(() => null);
          refAuthorId = ref?.author?.id ?? null;
        }
        if (refAuthorId === botId) {
          // Bot ke message ko reply: @mention jaisa hi, turant
          // signal, koi wait ni, session khul jata hai.
          if (m.channel?.name === 'chat') lastChatAt = Date.now();
          testSessions.set(m.author.id, Date.now() + 2 * 3600000);
          fire('reply-to-bot', m.author.id, m);
        } else {
          // Dusre bande ko reply — bot ka kaam ni, signal ni.
          // Chat active hai bas itna note karo.
          if (m.channel?.name === 'chat') lastChatAt = Date.now();
        }
        return;
      }
      // @Desire mention: kisi bhi text channel me, turant signal,
      // koi wait ni. Session bhi khul jata hai taaki uske agle
      // #chat message pe baat chalti rahe (2 ghante chuppi = band).
      if (explicitMention) {
        if (m.channel?.name === 'chat') lastChatAt = Date.now();
        testSessions.set(m.author.id, Date.now() + 2 * 3600000);
        fire('mention', m.author.id, m);
        return;
      }
      if (m.channel?.name !== 'chat') return;
      lastChatAt = Date.now();
      // Sirf naya member (ya welcome-test wala banda) — har message
      // pe turant signal.
      const test = testSessions.get(m.author.id);
      if (test && Date.now() <= test) {
        testSessions.set(m.author.id, Date.now() + 2 * 3600000); // refresh, limit ni
        fire('new-member-chat', m.author.id, m, true);
      } else if (newMembers.has(m.author.id)) {
        newMembers.set(m.author.id, Date.now()); // session refresh
        fire('new-member-chat', m.author.id, m);
      } else if (reviveSession && reviveSession.userId === m.author.id &&
          Date.now() <= reviveSession.expiresAt) {
        reviveSession.expiresAt = Date.now() + 2 * 3600000; // baat chalti rahe
        fire('revive-reply', m.author.id, m);
      } else if (reviveSession && reviveSession.userId !== m.author.id) {
        reviveSession = null; // dusra human flow me — Brew nikal jaye
      } else if (revive.count > 0 && revive.day === istDay() &&
          Date.now() - revive.lastAt <= 3 * 3600000) {
        // Revive ke 3 ghante ke andar pehla reply — session shuru.
        reviveSession = { userId: m.author.id, expiresAt: Date.now() + 2 * 3600000 };
        fire('revive-reply', m.author.id, m);
      }
      // Reply na aaye to kuch ni — shant, agle din ki try agle din.
    } catch { /* signal kabhi bot na giraye */ }
  });

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      if (url.pathname === '/health') return json(res, 200, { ok: true, bot: client.user?.tag ?? null });
      if (url.pathname === '/latest') {
        // Public hai — sirf seq/time/reason, content/memory ni.
        return json(res, 200, { seq: signal.seq, at: signal.at,
          reason: signal.reason, userId: signal.userId, test: signal.test });
      }
      if (req.headers.authorization !== `Bearer ${key}`) return json(res, 401, { error: 'unauthorized' });
      const g = client.guilds.cache.get(url.searchParams.get('guild')) || guild();
      if (!g) return json(res, 503, { error: 'guild not ready' });
      const body = req.method === 'POST' ? await readBody(req) : {};

      if (req.method === 'GET' && url.pathname === '/context') {
        // Ek call me poora signal context — Brew ko /messages + /user
        // alag-alag ni padhna, yahi sabse bada delay+token bacha.
        let suggestMention = null;
        if (signal.reason === 'dead-chat') {
          // Goal wala, haal me active banda — /members fetch ni chahiye.
          const cands = userDb.listUsers().filter((u) => u.goal && u.lastSeenAt)
            .sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));
          // Dusri revive try pe dusra banda — wahi bande ko din me
          // do baar mention karke peeche ni padna.
          const pick = cands[Math.min(revive.count - 1, cands.length - 1)] || cands[0];
          if (pick) suggestMention = { id: pick.id,
            name: pick.displayName || pick.username, goal: pick.goal };
        }
        return json(res, 200, {
          signal, channelId: signal.channelId || chatChannel()?.id || null,
          messages: recentChat,
          user: signal.userId ? userDb.getUser(signal.userId) : null,
          suggestMention,
          revive: signal.reason === 'dead-chat'
            ? { attempt: revive.count, maxPerDay: 2 } : null,
        });
      }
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
          // Fetch ni — message reference seedha, ek Discord call bacha.
          payload.reply = { messageReference: body.messageId, failIfNotExists: false };
        }
        sent = await ch.send(payload);
        // contents: tukdo me 2-3 chhote message ek hi call me
        // (human style), alag-alag exec ni.
        if (Array.isArray(body.contents)) {
          for (const c of body.contents.slice(0, 3)) {
            if (!String(c).trim()) continue;
            await new Promise((r) => setTimeout(r, 250));
            sent = await ch.send({ content: String(c).slice(0, 2000),
              allowedMentions: payload.allowedMentions });
          }
        }
        // note reply ke saath hi save — alag POST /user call ni.
        if (body.note && (body.noteUserId || signal.userId))
          userDb.updateUser(body.noteUserId || signal.userId, { note: body.note });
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
