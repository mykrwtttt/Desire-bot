// Boot health check: missing/duplicate channels, missing rank
// roles, bot role too low, missing permissions — reported once
// to #bot-logs instead of features failing silently.
export function healthProblems(guild, config, ctx) {
  const problems = [];
  if (!guild) return ['Configured guild not found — check GUILD_ID. ' +
    'The bot will not work in any other server.'];
  const norm = (s) => String(s || '').normalize('NFKD')
    .toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const [key, c] of Object.entries(config.channels || {})) {
    if (!c?.name && !c?.id) continue;
    const found = ctx.channelOf(guild, key);
    if (!found) { problems.push(`Channel missing: ${key} (${c.name || c.id})`); continue; }
    const dupes = [...guild.channels.cache.values()]
      .filter(x => norm(x.name) === norm(c.name || ''));
    if (c.name && dupes.length > 1)
      problems.push(`Duplicate channel name for ${key}: ${dupes.length} channels match "${c.name}" — the bot uses the first. Rename the extra one.`);
    const perms = found.permissionsFor?.(guild.members.me);
    if (found.isTextBased?.() && perms &&
        (!perms.has('ViewChannel') || !perms.has('SendMessages')))
      problems.push(`Bot cannot view/send in #${found.name} (${key}).`);
    // Slowmode on #progress blocks back-to-back proof photos
    // (audit 116). Channels are owner-managed, so the bot never
    // changes it — it reports it here for a one-tap manual fix.
    if (key === 'progress' && Number(found.rateLimitPerUser) > 0)
      problems.push(`#${found.name} has ${found.rateLimitPerUser}s slowmode — proof photos will be blocked back-to-back. Set slowmode to 0 in that channel.`);
  }
  const me = guild.members.me;
  for (const rank of ['E', 'D', 'C', 'B', 'A', 'S', 'SS']) {
    const role = [...guild.roles.cache.values()]
      .find(r => r.name === `rank ${rank}`);
    if (!role) problems.push(`Rank role missing: rank ${rank}`);
    else if (me && role.position >= me.roles.highest.position)
      problems.push(`Bot role is below "rank ${rank}" — rank sync will fail. Move the bot role up.`);
  }
  for (const [key, r] of Object.entries(config.roles || {})) {
    if ((r?.name || r?.id) && !ctx.roleOf(guild, key))
      problems.push(`Role missing: ${key} (${r.name || r.id})`);
  }
  // Gateway intents the features depend on (audit 125). The
  // portal-side privileged toggles cannot be set from code, but
  // a client started without them is visible here instead of
  // features silently doing nothing.
  const intents = guild.client?.options?.intents;
  if (intents?.has) {
    for (const [bit, name] of [[2, 'GuildMembers'], [256, 'GuildPresences'],
        [32768, 'MessageContent']])
      if (!intents.has(bit))
        problems.push(`Gateway intent ${name} is off — features that need it will not work. Enable it in the Discord developer portal (Bot page) and restart.`);
  }
  return problems;
}

// Runtime MessageContent detection (audit 125): with the intent
// off in the portal, member messages arrive with empty content.
// A real message always carries something, so several messages
// with no content, attachments, embeds or stickers in a row is
// the intent being off, not members posting nothing. Returns
// true once, when the warning should be logged.
export function emptyContentSignal(state, msg, now = Date.now()) {
  const empty = !String(msg?.content || '').trim() &&
    !(msg?.attachments?.size || msg?.attachments?.length) &&
    !(msg?.embeds?.length) && !(msg?.stickers?.size || msg?.stickers?.length);
  if (!empty) return false;
  state.times = (state.times || []).filter(t => now - t < 600_000);
  state.times.push(now);
  if (state.times.length >= 5 && !state.warned) {
    state.warned = true;
    return true;
  }
  return false;
}
