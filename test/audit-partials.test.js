// Audit partials bundle (da, 2026-12-30): workarounds for the
// 22 partial points — proof freshness/phash, alt age gates,
// midnight grace, SS prestige display, partner waitlist, health
// detection, render cap, Hindi card text, empty states.
import test from 'node:test';
import assert from 'node:assert/strict';
import { jpegExifDate, proofFreshness, perceptualHash,
  phashDistance, nearDuplicateProof } from '../src/lib/proofPhoto.js';
import { ageGate } from '../src/lib/anticheat.js';
import { promotionGate } from '../src/lib/promotion.js';
import { graceDateFor, prevDayStr } from '../src/lib/social.js';
import { rankLabel, prestigeSuffix, nicknameWithRank, ensureQuests,
  completeQuest, applyPenalty, refundGracePenalty } from '../src/lib/game.js';
import { addToPartnerWaitlist, partnerWaitersToPing,
  markPartnerWaitersPinged, prunePartnerWaitlist,
  removeFromPartnerWaitlist } from '../src/lib/partner.js';
import { healthProblems, emptyContentSignal } from '../src/lib/health.js';
import { createSemaphore } from '../src/lib/renderQueue.js';
import { emptyState } from '../src/lib/ui.js';
import { hunterCardPng, questCardPng, cardDisplayText }
  from '../src/lib/playerCard.js';
import profileModule from '../src/modules/profile.js';

// Minimal JPEG with an EXIF DateTimeOriginal.
function jpegWithExif(dateStr) {
  const tiff = Buffer.alloc(66);
  tiff.write('II', 0, 'latin1'); tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4); // IFD0 at 8
  tiff.writeUInt16LE(1, 8); // one entry
  tiff.writeUInt16LE(0x8769, 10); tiff.writeUInt16LE(4, 12);
  tiff.writeUInt32LE(1, 14); tiff.writeUInt32LE(26, 18); // Exif IFD at 26
  tiff.writeUInt32LE(0, 22);
  tiff.writeUInt16LE(1, 26);
  tiff.writeUInt16LE(0x9003, 28); tiff.writeUInt16LE(2, 30);
  tiff.writeUInt32LE(20, 32); tiff.writeUInt32LE(46, 36); // string at 46
  tiff.writeUInt32LE(0, 42);
  tiff.write(dateStr + '\0', 46, 'latin1');
  const seg = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const head = Buffer.alloc(4);
  head[0] = 0xff; head[1] = 0xd8; head[2] = 0xff; head[3] = 0xe1;
  const len = Buffer.alloc(2); len.writeUInt16BE(seg.length + 2);
  return Buffer.concat([head, len, seg, Buffer.from([0xff, 0xd9])]);
}

test('proof EXIF: clearly old photo is stale, fresh/unknown count', () => {
  const now = Date.UTC(2026, 11, 30, 12, 0, 0);
  const old = jpegWithExif('2026:12:01 10:00:00');
  assert.equal(jpegExifDate(old), Date.UTC(2026, 11, 1, 10, 0, 0));
  assert.equal(proofFreshness(old, now).status, 'stale');
  assert.equal(proofFreshness(
    jpegWithExif('2026:12:30 09:00:00'), now).status, 'fresh');
  // No EXIF (screenshot/PNG) and wrong future clock: unknown.
  assert.equal(proofFreshness(Buffer.from('not a jpeg'), now).status,
    'unknown');
  assert.equal(proofFreshness(
    jpegWithExif('2027:06:01 09:00:00'), now).status, 'unknown');
});

test('perceptual hash catches re-upload, not a different photo', () => {
  const a = hunterCardPng({ username: 'alpha', level: 5, rank: 'D' });
  const b = questCardPng({ username: 'beta', lines: ['Study maths'] });
  const ha = perceptualHash(a), hb = perceptualHash(b);
  assert.ok(ha && hb);
  assert.equal(phashDistance(ha, ha), 0);
  assert.ok(phashDistance(ha, hb) > 4, 'different images differ');
  assert.ok(nearDuplicateProof([{ h: ha, at: 1 }], ha));
  assert.equal(nearDuplicateProof([{ h: hb, at: 1 }], ha), null);
  assert.equal(perceptualHash(Buffer.from('junk')), null);
});

test('alt age gates: farmable rewards wait, unknown age passes', () => {
  const now = Date.now();
  assert.equal(ageGate({ createdTimestamp: now - 3600e3 },
    { minAccountMs: 3 * 86_400_000, now }).ok, false);
  assert.equal(ageGate({ createdTimestamp: now - 10 * 86_400_000 },
    { minAccountMs: 3 * 86_400_000, now }).ok, true);
  assert.equal(ageGate({}, { minAccountMs: 86_400_000, now }).ok, true);
  const freshAlt = { user: { createdTimestamp: now - 3600e3 },
    joinedTimestamp: now - 3600e3 };
  assert.equal(promotionGate(freshAlt, now).ok, false);
  const normal = { user: { createdTimestamp: now - 30 * 86_400_000 },
    joinedTimestamp: now - 2 * 86_400_000 };
  assert.equal(promotionGate(normal, now).ok, true);
});

test('midnight grace window is 00:00-02:00 IST for yesterday', () => {
  // 19:00 UTC = 00:30 IST next day.
  assert.equal(graceDateFor(new Date('2026-12-30T19:00:00Z')),
    '2026-12-30');
  // 20:30 UTC = 02:00 IST: grace over.
  assert.equal(graceDateFor(new Date('2026-12-30T20:30:00Z')), null);
  // 18:29 UTC = 23:59 IST: still the same day, no grace needed.
  assert.equal(graceDateFor(new Date('2026-12-30T18:29:00Z')), null);
  assert.equal(prevDayStr('2027-01-01'), '2026-12-31');
});

test('grace completion refunds the charged penalty day once', () => {
  const rec = { xp: 100, game: { goals: ['study'], coins: 0 } };
  ensureQuests(rec, 'u', '2026-12-29');
  delete rec.game.quests[0].noPenalty; // established member, not first day
  const pen = applyPenalty(rec, '2026-12-30');
  assert.equal(pen.missedDays, 1);
  assert.equal(rec.xp, 80);
  const r = completeQuest(rec, '2026-12-29', 'progress-photo', 'photo:g');
  assert.equal(r.ok, true);
  const refund = refundGracePenalty(rec, '2026-12-29');
  assert.equal(refund.ok, true);
  assert.equal(rec.xp, 100 + r.xp, 'penalty back, share kept');
  assert.equal(refundGracePenalty(rec, '2026-12-29').ok, false,
    'never twice');
});

test('SS prestige shows as SS★ in label and nickname', () => {
  assert.equal(rankLabel('SS', 2), 'SS★2');
  assert.equal(rankLabel('SS', 0), 'SS');
  assert.equal(rankLabel('A', 2), 'A');
  assert.equal(prestigeSuffix('A', 2), ' · ★2');
  assert.equal(prestigeSuffix('SS', 2), '');
  const nick = nicknameWithRank('a'.repeat(40), 'SS', 12);
  assert.ok(nick.length <= 32);
  assert.ok(nick.endsWith('[SS★12 Rank]'));
});

test('partner waitlist: cap, cooldown, expiry, removal', () => {
  const db = {};
  const now = Date.now();
  for (let i = 0; i < 8; i++)
    addToPartnerWaitlist(db, `w${i}`, now - (8 - i) * 3600e3);
  const ping = partnerWaitersToPing(db, 'searcher', now);
  assert.equal(ping.length, 5, 'capped');
  assert.equal(ping[0].userId, 'w0', 'oldest first');
  markPartnerWaitersPinged(db, ping.map(e => e.userId), now);
  const next = partnerWaitersToPing(db, 'searcher', now);
  assert.deepEqual(next.map(e => e.userId), ['w5', 'w6', 'w7'],
    'pinged this week are skipped');
  assert.equal(partnerWaitersToPing(db, 'w5', now)
    .some(e => e.userId === 'w5'), false, 'never ping the searcher');
  removeFromPartnerWaitlist(db, 'w5');
  assert.equal(db.partnerWait.some(e => e.userId === 'w5'), false);
  addToPartnerWaitlist(db, 'stale', now - 15 * 86_400_000);
  prunePartnerWaitlist(db, now);
  assert.equal(db.partnerWait.some(e => e.userId === 'stale'), false,
    'expired after 14 days');
});

test('health: progress slowmode and missing intents are reported', () => {
  const progress = { name: 'progress', rateLimitPerUser: 30,
    isTextBased: () => true,
    permissionsFor: () => ({ has: () => true }) };
  const guild = {
    channels: { cache: new Map([['1', progress]]) },
    roles: { cache: new Map() },
    members: { me: { roles: { highest: { position: 99 } } } },
    client: { options: { intents: { has: (bit) => bit !== 32768 } } },
  };
  const ctx = { channelOf: (g, key) => key === 'progress' ? progress : null,
    roleOf: () => null };
  const problems = healthProblems(guild,
    { channels: { progress: { name: 'progress' } }, roles: {} }, ctx);
  assert.ok(problems.some(x => /slowmode/.test(x)), problems.join(' | '));
  assert.ok(problems.some(x => /MessageContent/.test(x)));
});

test('empty-content signal fires once after repeated empty messages', () => {
  const state = { times: [], warned: false };
  const empty = { content: '', attachments: new Map(), embeds: [],
    stickers: new Map() };
  for (let i = 0; i < 4; i++)
    assert.equal(emptyContentSignal(state, empty), false);
  assert.equal(emptyContentSignal(state, empty), true);
  assert.equal(emptyContentSignal(state, empty), false, 'once only');
  assert.equal(emptyContentSignal({ times: [] },
    { content: 'hello', attachments: new Map(), embeds: [] }), false);
  assert.equal(emptyContentSignal({ times: [] },
    { content: '', attachments: new Map([['1', {}]]), embeds: [] }),
    false, 'photo-only message is real');
});

test('render semaphore caps concurrency, queue still completes', async () => {
  const sem = createSemaphore(2);
  let active = 0, peak = 0;
  const job = () => sem.run(async () => {
    active++; peak = Math.max(peak, active);
    await new Promise(r => setTimeout(r, 10));
    active--;
    return true;
  });
  const out = await Promise.all([job(), job(), job(), job(), job()]);
  assert.deepEqual(out, [true, true, true, true, true]);
  assert.equal(peak, 2);
});

test('empty state shape and card text without tofu boxes', () => {
  const text = emptyState('No guilds yet.', '`/guild create` starts one.');
  assert.match(text, /\*\*No guilds yet\.\*\*/);
  assert.match(text, /» Next step: `\/guild create`/);
  assert.equal(cardDisplayText('da 🔥🔥'), 'da');
  assert.equal(cardDisplayText('SS★2 ✓'), 'SS★2 ✓');
  assert.equal(cardDisplayText('नमस्ते'), 'नमस्ते');
});

test('cards: Hindi name, SS prestige, not-started, 8-task height', () => {
  for (const png of [
    hunterCardPng({ username: 'नमस्ते दुनिया', level: 90, rank: 'SS★2',
      prestige: 2, coins: 500 }),
    hunterCardPng({ username: 'newmember', notStarted: true }),
    questCardPng({ username: 'नमस्ते', rank: 'SS★2',
      lines: Array.from({ length: 8 }, (_, i) =>
        `Task ${i + 1}: do the work properly and post proof`),
      proofNote: 'Note: post a proof photo in ·progress for each task',
      xp: 90, coins: 40 }),
  ]) assert.equal(png.subarray(1, 4).toString(), 'PNG');
});

test('profile show: rank text beside card, not-started next step', async () => {
  const db = { users: { u1: { xp: 0, game: { coins: 0, card: {} } } },
    guilds: {} };
  const ctx = { getDb: () => db, save: () => {},
    user: (id) => (db.users[id] ??= { xp: 0 }),
    config: { supporterHelpTarget: 50, supporterLearnTarget: 3 },
    embed: (t, d, o = {}) => ({ title: t, description: d, ...o }),
    buttons: (...r) => r, roleOf: () => null, SEP: '---',
    channelOf: (g, key) => ({ id: key }) };
  let out = null;
  await profileModule.onCommand({ commandName: 'profile',
    user: { id: 'u1', username: 'da' },
    guild: { members: { cache: new Map(), fetch: async () => null } },
    options: { getSubcommand: () => 'show', getUser: () => null },
    reply: async (p) => { out = p; } }, ctx);
  assert.equal(out.files[0].name, 'hunter-card.png');
  assert.match(out.embeds[0].description, /has not started yet/);
  assert.match(out.embeds[0].description, /Next step/);
  assert.match(out.embeds[0].title, /Rank E/);
});
