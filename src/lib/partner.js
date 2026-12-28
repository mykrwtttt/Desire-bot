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
  return { roleRemoved, postsClosed };
}
