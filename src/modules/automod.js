import { checkContent, isFlooding, contentKey } from '../lib/automod.js';

// Automod: invite links, mention spam, flood, repeats, shouting.
// Log-only by default; AUTOMOD_DELETE=true also deletes. Staff exempt.
const recent = new Map(); // userId -> {times:[], lastKey, dup}
export default {
  name: 'automod',
  async onMessage(msg, ctx) {
    const { config, log, isStaff } = ctx;
    const now = Date.now();
    const st = recent.get(msg.author.id) ?? { times: [], lastKey: '', dup: 0 };
    st.times = [...st.times.filter(t => now - t < 10_000), now];
    const key = contentKey(msg.content);
    st.dup = key && key === st.lastKey ? st.dup + 1 : 0; st.lastKey = key;
    recent.set(msg.author.id, st);
    const reasons = checkContent(msg.content);
    if (isFlooding(st.times, now)) reasons.push('message flood');
    if (st.dup >= 2) reasons.push('repeated same message');
    if (reasons.length && !isStaff(msg.member)) {
      await log(msg.guild, 'automod flag',
        `» ${msg.author.tag} in #${msg.channel.name}\n» ${reasons.join(', ')}\n» ${msg.content.slice(0, 300)}`);
      if (config.automodDelete) { await msg.delete().catch(() => {}); return false; }
    }
    return true; // false = stop later modules (message deleted)
  },
};
