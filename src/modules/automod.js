import { Events } from 'discord.js';
import { checkContent, isFlooding, contentKey } from '../lib/automod.js';

// Automod/security: invite links, mention spam, flood, repeats.
// Caps allowed. Flagged messages are deleted + logged. Staff exempt.
const recent = new Map(); // userId -> {times:[], lastKey, dup}
export default {
  name: 'automod',
  register(ctx) {
    // Edit bypass: post clean, edit in an invite — check edits too.
    ctx.client.on(Events.MessageUpdate, async (_old, msg) => {
      try {
        if (!msg.guild || msg.author?.bot || !ctx.isEnabled('automod')) return;
        const own = (ctx.config.invite || '').split('/').pop();
        const reasons = checkContent(msg.content, own);
        if (reasons.length && !ctx.isStaff(msg.member)) {
          ctx.automodDeletes?.mark(msg.id);
          await ctx.log(msg.guild, 'automod flag',
            `» **Member:** ${msg.author.tag}\n\n» **Channel:** <#${msg.channel.id}> (edited message)\n\n` +
            `» **Reason:** ${reasons.join(', ')}\n\n» **Deleted:** ${(msg.content || '').slice(0, 300)}`, 'mod');
          await msg.delete().catch(() => {});
        }
      } catch {}
    });
  },
  async onMessage(msg, ctx) {
    const { config, log, isStaff } = ctx;
    const now = Date.now();
    const st = recent.get(msg.author.id) ?? { times: [], lastKey: '', dup: 0 };
    st.times = [...st.times.filter(t => now - t < 10_000), now];
    const key = contentKey(msg.content);
    st.dup = key && key === st.lastKey ? st.dup + 1 : 0; st.lastKey = key;
    recent.set(msg.author.id, st);
    if (recent.size > 500) for (const [k,v] of recent) if (now - (v.times.at(-1)||0) > 60_000) recent.delete(k);
    const reasons = checkContent(msg.content, (config.invite || '').split('/').pop());
    if (isFlooding(st.times, now)) reasons.push('message flood');
    if (st.dup >= 2) reasons.push('repeated same message');
    if (reasons.length && !isStaff(msg.member)) {
      ctx.automodDeletes?.mark(msg.id);
      await log(msg.guild, 'automod flag',
        `» **Member:** ${msg.author.tag}\n\n» **Channel:** <#${msg.channel.id}>\n\n` +
        `» **Reason:** ${reasons.join(', ')}\n\n» **Deleted:** ${msg.content.slice(0, 300)}`, 'mod');
      await msg.delete().catch(() => {}); return false;
    }
    return true; // false = stop later modules (message deleted)
  },
};
