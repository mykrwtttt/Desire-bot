// Pure /announce validation. The module resolves the channel/role from
// cache and passes plain facts here, so every rejection is testable.
// Ping choices are none/updates only — no @everyone option by design.
export const ANNOUNCE_PINGS = ['none', 'updates'];

export function announceTargetError({ guildId, targetGuildId, isText, canSend, canEmbed, ping, hasUpdatesRole } = {}) {
  if (!targetGuildId || targetGuildId !== guildId)
    return 'That channel is not in this server.';
  if (!isText)
    return 'Pick a text channel for the announcement.';
  if (!canSend || !canEmbed)
    return 'I cannot post messages in that channel. Check my permissions there.';
  if (ping && !ANNOUNCE_PINGS.includes(ping))
    return 'Ping can only be none or updates.';
  if (ping === 'updates' && !hasUpdatesRole)
    return 'The @updates role was not found, so nothing was posted.';
  return null;
}
