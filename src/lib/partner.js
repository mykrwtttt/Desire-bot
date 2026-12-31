// Partner loop: posting in #partner (or /partner looking, or onboarding)
// gives the looking-for-partner role; finding a partner (forum "No",
// /partner found, ) removes the role AND closes the
// member's open #partner posts, so mentions/prompts stop. Auto-close
// after 7 days of no reply deliberately keeps the role: silence is not
// "found one", and /partner found is always there to leave the loop.
export const lookingRole = (guild, ctx) =>
  guild?.roles?.cache?.find(r => /looking for (a )?partner/i.test(r.name)) ||
  ctx.roleOf(guild, 'looking-partner');

export async function addLooking(member, ctx, why) {
  const r = member && lookingRole(member.guild, ctx);
  if (!r || member.roles.cache.has(r.id)) return false;
  return member.roles.add(r, why).then(() => true).catch(() => false);
}
export async function removeLooking(member, ctx, why) {
  const r = member && lookingRole(member.guild, ctx);
  if (!r || !member.roles.cache.has(r.id)) return false;
  return member.roles.remove(r, why).then(() => true).catch(() => false);
}
// Close every open #partner post owned by userId (except exceptId, which
// the caller closes itself). Returns how many were closed.
export async function closePartnerPosts(guild, ctx, userId, why, exceptId = null) {
  const forum = ctx.channelOf(guild, 'partner');
  const active = await forum?.threads?.fetchActive().catch(() => null);
  let closed = 0;
  for (const thread of active?.threads.values() ?? []) {
    if (thread.ownerId !== userId || thread.id === exceptId) continue;
    const db = ctx.getDb(); if (db.forums) delete db.forums[thread.id]; ctx.save();
    await thread.send({ allowedMentions: { parse: [] }, embeds: [ctx.embed('post closed', `${ctx.SEP}\n\n» ${why}\n\nThank you for being here.\n\n${ctx.SEP}`)] }).catch(() => {});
    await thread.setLocked(true, why).catch(() => {});
    await thread.setArchived(true, why).catch(() => {});
    closed++;
  }
  return closed;
}
// Partner found / no longer looking: role off + posts closed, together,
// so neither half of the loop can keep running on its own.
export async function partnerDone(guild, ctx, userId, why, exceptId = null) {
  const member = await guild.members.fetch(userId).catch(() => null);
  const roleRemoved = member ? await removeLooking(member, ctx, why) : false;
  const postsClosed = await closePartnerPosts(guild, ctx, userId, why, exceptId);
  removeFromPartnerWaitlist(ctx.getDb(), userId); ctx.save();
  return { roleRemoved, postsClosed };
}

// Partner waitlist (audit 86): a search with no match used to
// dead-end. Opted-in searchers (looking role on, asked for a
// match) wait here; the next new partner post pings the oldest
// few who have not been pinged in a week. Entries expire after
// 14 days so nobody is pinged for a search they forgot.
export const PARTNER_WAIT_MS = 14 * 86_400_000;
export const PARTNER_PING_COOLDOWN_MS = 7 * 86_400_000;
export const PARTNER_PING_CAP = 5;
export function prunePartnerWaitlist(db, now = Date.now()) {
  db.partnerWait = (Array.isArray(db.partnerWait) ? db.partnerWait : [])
    .filter(e => e?.userId && now - (e.since || 0) < PARTNER_WAIT_MS);
  return db.partnerWait;
}
export function addToPartnerWaitlist(db, userId, now = Date.now()) {
  const list = prunePartnerWaitlist(db, now);
  const existing = list.find(e => e.userId === userId);
  if (existing) { existing.since = now; return existing; }
  const entry = { userId, since: now, pingedAt: 0 };
  list.push(entry);
  return entry;
}
export function removeFromPartnerWaitlist(db, userId) {
  db.partnerWait = (Array.isArray(db.partnerWait) ? db.partnerWait : [])
    .filter(e => e.userId !== userId);
}
// Who to ping for a new search: oldest waiting first, never the
// searcher, never someone pinged this week, hard cap.
export function partnerWaitersToPing(db, excludeId, now = Date.now()) {
  return prunePartnerWaitlist(db, now)
    .filter(e => e.userId !== excludeId &&
      now - (e.pingedAt || 0) >= PARTNER_PING_COOLDOWN_MS)
    .sort((a, b) => a.since - b.since)
    .slice(0, PARTNER_PING_CAP);
}
export function markPartnerWaitersPinged(db, ids, now = Date.now()) {
  for (const e of db.partnerWait || [])
    if (ids.includes(e.userId)) e.pingedAt = now;
}
