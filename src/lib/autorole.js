// Auto member role: every human gets @member (and @updates on join).
// Boot sync fixes existing humans who joined before the bot / while it
// was offline. Bots never get it. Failures are reported, never silent.
export const AUTO_JOIN_ROLES = ['member', 'updates'];

export async function grantAutoRoles(member, roleOf, keys = AUTO_JOIN_ROLES) {
  const added = [], errors = [];
  if (!member || member.user?.bot || member.pending) return { added, errors };
  for (const key of keys) {
    const role = roleOf(member.guild, key);
    if (!role) { errors.push(`${key}: role not found`); continue; }
    if (member.roles.cache.has(role.id)) continue;
    try {
      await member.roles.add(role, 'Desire auto member role');
      added.push(role.name);
    } catch (e) { errors.push(`${key}: ${e.message}`); }
  }
  return { added, errors };
}

// members: iterable of GuildMember. Only @member is synced on boot —
// @updates is a join-time opt-in-ish default, not forced on old members.
export async function syncMemberRole(members, roleOf) {
  let checked = 0, granted = 0;
  const errors = [];
  for (const member of members) {
    if (!member || member.user?.bot) continue;
    checked++;
    const { added, errors: errs } = await grantAutoRoles(member, roleOf, ['member']);
    if (added.length) granted++;
    for (const e of errs) errors.push(`${member.user?.tag || member.id}: ${e}`);
  }
  return { checked, granted, errors };
}
