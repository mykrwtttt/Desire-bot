// Promotion channel policy (pure, testable).
// One member post every 24 hours. Discord slowmode caps at 6 hours,
// so the bot enforces the full day itself and persists it in the store.
export const PROMOTION_COOLDOWN_MS = 24 * 60 * 60 * 1000;
// Alt bypass (audit 115): the 24h rule is per account, so a fresh
// alt could post a second link at once. Promotion now also needs
// a 7-day-old account that has been in the server a day — normal
// members promoting their own work are unaffected after day one,
// throwaway alts are not worth making. Staff stay exempt.
export const PROMOTION_MIN_ACCOUNT_MS = 7 * 86_400_000;
export const PROMOTION_MIN_MEMBER_MS = 86_400_000;
export function promotionGate(member, now = Date.now()) {
  const created = member?.user?.createdTimestamp || 0;
  const joined = member?.joinedTimestamp || 0;
  if (created && now - created < PROMOTION_MIN_ACCOUNT_MS)
    return { ok: false, reason: 'account-too-new',
      retryAfterMs: PROMOTION_MIN_ACCOUNT_MS - (now - created) };
  if (joined && now - joined < PROMOTION_MIN_MEMBER_MS)
    return { ok: false, reason: 'member-too-new',
      retryAfterMs: PROMOTION_MIN_MEMBER_MS - (now - joined) };
  return { ok: true };
}

export function promotionState(db) {
  db.promotion ??= {};
  db.promotion.users ??= {};
  return db.promotion;
}

// Returns {allowed, remainingMs, record}. Does not record by itself:
// callers record only after the message/thread is accepted.
export function promotionCheck(db, userId, now = Date.now()) {
  const rec = promotionState(db).users[userId] || null;
  const lastAt = Number(rec?.lastAt || 0);
  const remainingMs = lastAt ? Math.max(0, lastAt + PROMOTION_COOLDOWN_MS - now) : 0;
  return { allowed: remainingMs === 0, remainingMs, record: rec };
}

export function recordPromotion(db, userId, now = Date.now(), messageId = '', extra = {}) {
  const state = promotionState(db);
  const prev = state.users[userId] || {};
  state.users[userId] = { ...prev, ...extra, lastAt: now,
    messageId: messageId || prev.messageId || '' };
  return state.users[userId];
}

// A thread created as the one promotion post still needs its starter
// message. That first message in the recorded thread is allowed once;
// later messages in the same thread wait for the 24 hours.
export function isPromotionThreadStarter(db, userId, channelId) {
  const rec = promotionState(db).users[userId];
  return !!rec && rec.threadId === channelId && !rec.threadStarterUsed;
}
export function markPromotionThreadStarter(db, userId, messageId = '') {
  const rec = promotionState(db).users[userId];
  if (rec) { rec.threadStarterUsed = true; if (messageId) rec.messageId = messageId; }
  return rec || null;
}

// Repeat abuse only: first extra attempt is just deleted + notice;
// further attempts inside the same cooldown are logged once.
export function recordPromotionViolation(db, userId, now = Date.now()) {
  const state = promotionState(db);
  const rec = state.users[userId] ??= { lastAt: 0 };
  const sameWindow = rec.violationWindow === rec.lastAt;
  rec.violations = sameWindow ? (rec.violations || 0) + 1 : 1;
  rec.violationWindow = rec.lastAt;
  rec.lastViolationAt = now;
  return { violations: rec.violations, shouldLog: rec.violations === 2 };
}

// Rebuild from channel history when data is lost: latest human message
// per author inside the cooldown window wins; never downgrades newer data.
export function rebuildPromotionFromHistory(db, messages, now = Date.now()) {
  const state = promotionState(db);
  let changed = 0;
  for (const m of messages || []) {
    const userId = m.authorId || m.author?.id;
    const ts = Number(m.createdTimestamp || m.createdAt?.getTime?.() || 0);
    if (!userId || m.author?.bot || !ts || now - ts >= PROMOTION_COOLDOWN_MS) continue;
    if (ts > Number(state.users[userId]?.lastAt || 0)) {
      state.users[userId] = { ...(state.users[userId] || {}), lastAt: ts, messageId: m.id || '' };
      changed++;
    }
  }
  return changed;
}

export function formatPromotionWait(ms) {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return rest ? `${hours}h ${rest}m` : `${hours} hour${hours === 1 ? '' : 's'}`;
}
