// Stateless boot: the Discord server is the source of truth, so moving
// hosts (Actions -> HostMyBot, fresh disk, token only) loses nothing.
// Rules/sticky messages are found by scanning channel history/pins,
// levels seed from level roles, supporter counts are rebuilt by scanning
// help/resources forums, open tickets are rediscovered from channels.
// Local data is only needed for streak / buddy / warnings / exact XP.
export function findOwnEmbed(messages, botId, titles) {
  const list = Array.isArray(messages) ? messages : [...(messages?.values?.() ?? [])];
  return list.find(m => m.author?.id === botId && titles.includes(m.embeds?.[0]?.title)) || null;
}
export function ticketOwnerFromChannel(ch, botId, staffIds = []) {
  const topic = /ticket-owner:(\d{5,})/.exec(ch.topic || '');
  if (topic) return topic[1];
  for (const ow of ch.permissionOverwrites?.cache?.values?.() ?? ch.permissionOverwrites ?? []) {
    const id = ow.id;
    // discord.js overwrite type: 0=role, 1=member. Members only.
    if (id && id !== botId && !staffIds.includes(id) && ow.type === 1) return id;
  }
  return null;
}
export const isTicketChannel = (ch) => /^ticket-/.test(ch?.name || '');
// Merge scanned supporter counts into a record: never lower a count.
export function mergeSupporterCounts(rec, scanned) {
  rec.helpMessages = Math.max(rec.helpMessages || 0, scanned.help || 0);
  rec.learnPosts = Math.max(rec.learnPosts || 0, scanned.learn || 0);
  return rec;
}
