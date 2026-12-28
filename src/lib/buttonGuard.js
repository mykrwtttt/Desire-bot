// Button/select spam guard (pure, unit-tested).
// Fast pressing must register once: duplicate interaction deliveries are
// ignored, one action per message/channel runs at a time, and a short
// cooldown follows. Help select/nav queued while busy keeps latest only.

export function buttonKey({ customId = '', userId = '', messageId = '', channelId = '' } = {}) {
  const id = String(customId);
  if (id.startsWith('help:')) return { key: `help:${messageId || channelId}:${userId}`, cooldownMs: 1_000, queueLatest: true };
  if (id.startsWith('forum:')) return { key: `forum:${channelId}`, cooldownMs: 5_000 };
  if (id === 'ticket_claim' || id === 'ticket_close')
    return { key: `ticket:${channelId}`, cooldownMs: 5_000 };
  // Quick buttons (profile/rank/daily/supporter/level-up), rules map/guide:
  // one press per user per message, alternating buttons cannot spam replies.
  return { key: `ui:${messageId || channelId}:${userId}`, cooldownMs: 3_000 };
}

export class ButtonGuard {
  constructor({ seenTtlMs = 10 * 60_000 } = {}) {
    this.seen = new Map();      // interactionId -> expiresAt
    this.inFlight = new Set();  // lock keys currently processing
    this.cooldownUntil = new Map();
    this.pending = new Map();   // lock key -> latest queued payload
    this.seenTtlMs = seenTtlMs;
  }

  // Returns { ok:true, release } | { ok:false, reason:'duplicate'|'busy'|'cooldown', waitMs, queued }
  acquire({ interactionId, customId, userId, messageId, channelId, payload = null, now = Date.now() } = {}) {
    if (interactionId) {
      if ((this.seen.get(interactionId) || 0) > now)
        return { ok: false, reason: 'duplicate', waitMs: 0 };
      this.seen.set(interactionId, now + this.seenTtlMs);
      if (this.seen.size > 5_000)
        for (const [k, exp] of this.seen) if (exp <= now) this.seen.delete(k);
    }
    const { key, cooldownMs, queueLatest } = buttonKey({ customId, userId, messageId, channelId });
    if (this.inFlight.has(key)) {
      if (queueLatest && payload) {
        this.pending.set(key, payload); // latest wins, earlier queued dropped
        return { ok: false, reason: 'busy', waitMs: 0, queued: true, key };
      }
      return { ok: false, reason: 'busy', waitMs: 0, key };
    }
    const until = this.cooldownUntil.get(key) || 0;
    if (until > now) {
      if (queueLatest && payload) {
        this.pending.set(key, payload);
        return { ok: false, reason: 'cooldown', waitMs: until - now, queued: true, key };
      }
      return { ok: false, reason: 'cooldown', waitMs: until - now, key };
    }
    this.inFlight.add(key);
    let released = false;
    const release = (at = Date.now()) => {
      if (released) return null;
      released = true;
      this.inFlight.delete(key);
      this.cooldownUntil.set(key, at + cooldownMs);
      const next = this.pending.get(key) || null;
      this.pending.delete(key);
      return next; // caller may run the latest queued action after cooldown
    };
    return { ok: true, key, cooldownMs, release };
  }

  // After release, re-acquire for a queued payload once cooldown passes.
  // Returns a promise of the acquire result (for help select latest-only).
  async acquireQueued(payload, { now = Date.now() } = {}) {
    const { key } = buttonKey(payload);
    const wait = Math.max(0, (this.cooldownUntil.get(key) || 0) - now);
    if (wait) await new Promise(r => setTimeout(r, wait));
    return this.acquire({ ...payload, payload: null });
  }
}
