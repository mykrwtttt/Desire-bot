// Ticket embed text — pure helper so tests stay light.
// No mention syntax inside the embed: the single outside mention on the
// first message is the only ping. User reason text is mention-sanitised.
export const cleanTicketReason = (reason) => String(reason || 'no reason given')
  .replace(/<@[!&]?\d+>/g, '@mention')
  .replace(/@(everyone|here)\b/g, '@ $1')
  .slice(0, 500);

export function ticketEmbedText({ SEP, reason, ownerName, status = 'Open', claimedByName = null }) {
  return `${SEP}\n\n` +
    `**Status** — ${status}\n` +
    `**Opened by** — ${ownerName}\n` +
    (claimedByName ? `**Claimed by** — ${claimedByName}\n` : '') +
    `\n**Reason**\n${cleanTicketReason(reason)}\n\n${SEP}\n\n` +
    `**What happens next**\n` +
    `» Support will reach out here as fast as they can.\n` +
    `» Add any extra details or screenshots in this channel.\n\n${SEP}\n\n` +
    `**Ticket rules**\n` +
    `» Please do not mention or ping staff or support.\n` +
    `» Pinging can delay help, because it interrupts the people already helping others.\n` +
    `» Repeated pinging may lead to this ticket being closed, or a ban from creating tickets.\n\n${SEP}`;
}
