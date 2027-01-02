// Audit partials bundle (da, 2026-12-30): alt age gates,
// midnight grace, partner waitlist, health detection, render
// cap, Hindi card text, empty states, plain /profile.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ageGate } from '../src/lib/anticheat.js';
import { graceDateFor, prevDayStr } from '../src/lib/social.js';
import { rankLabel, nicknameWithRank } from '../src/lib/rank.js';
import { addToPartnerWaitlist, partnerWaitersToPing,
  markPartnerWaitersPinged, prunePartnerWaitlist,
  removeFromPartnerWaitlist } from '../src/lib/partner.js';
import { healthProblems, emptyContentSignal } from '../src/lib/health.js';
import { createSemaphore } from '../src/lib/renderQueue.js';
import { emptyState } from '../src/lib/ui.js';
import { hunterCardPng, cardDisplayText }
  from '../src/lib/playerCard.js';
import profileModule from '../src/modules/profile.js';

test('alt age gates: farmable rewards wait, unknown age passes', () => {
  const now = Date.now();
  assert.equal(ageGate({ createdTimestamp: now - 3600e3 },
    { minAccountMs: 3 * 86_400_000, now }).ok, false);
  assert.equal(ageGate({ createdTimestamp: now - 10 * 86_400_000 },
    { minAccountMs: 3 * 86_400_000, now }).ok, true);
  assert.equal(ageGate({}, { minAccountMs: 86_400_000, now }).ok, true);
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

test('SS rank shows plain in label and nickname (no prestige)', () => {
  assert.equal(rankLabel('SS'), 'SS');
  assert.equal(rankLabel('A'), 'A');
  const nick = nicknameWithRank('a'.repeat(40), 'SS');
  assert.ok(nick.length <= 32);
  assert.ok(nick.endsWith('[SS Rank]'));
  assert.doesNotMatch(nick, /★/);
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
  const text = emptyState('No streak yet.', 'Post a progress photo in #progress.');
  assert.match(text, /\*\*No streak yet\.\*\*/);
  assert.match(text, /» Next step: Post a progress photo in #progress\./);
  assert.equal(cardDisplayText('da 🔥🔥'), 'da');
  assert.equal(cardDisplayText('SS★2 ✓'), 'SS★2 ✓');
  assert.equal(cardDisplayText('नमस्ते'), 'नमस्ते');
});

test('cards: Hindi name, SS rank, not-started', () => {
  for (const png of [
    hunterCardPng({ username: 'नमस्ते दुनिया', rank: 'SS',
      streak: 12, xp: 1192550, xpNext: 1192550 }),
    hunterCardPng({ username: 'newmember', notStarted: true }),
  ]) assert.equal(png.subarray(1, 4).toString(), 'PNG');
});

test('profile: plain optional-user hunter card, photo only', async () => {
  const db = { users: { u1: { xp: 0 } } };
  const ctx = { getDb: () => db, save: () => {},
    user: (id) => (db.users[id] ??= { xp: 0 }),
    config: { supporterHelpTarget: 50, supporterLearnTarget: 3 },
    embed: (t, d, o = {}) => ({ title: t, description: d, ...o }),
    buttons: (...r) => r, roleOf: () => null, SEP: '---',
    channelOf: (g, key) => ({ id: key }) };
  // Plain /profile: no subcommand, optional user defaults to self.
  assert.deepEqual(profileModule.commands, ['profile']);
  let out = null;
  await profileModule.onCommand({ commandName: 'profile',
    user: { id: 'u1', username: 'da' },
    guild: { members: { cache: new Map(), fetch: async () => null } },
    options: { getUser: () => null },
    deferReply: async () => {},
    editReply: async (p) => { out = p; },
    reply: async (p) => { out = p; } }, ctx);
  assert.equal(out.files[0].name, 'hunter-card.png');
  assert.deepEqual(out.embeds, [], 'photo only, no duplicate embed');
  assert.deepEqual(out.allowedMentions, { parse: [] });
});
