import { Events, PermissionFlagsBits } from 'discord.js';

import { grantAutoRoles } from '../lib/autorole.js';
import { welcomeCardPng } from '../lib/playerCard.js';
import { savedTemplate } from '../lib/embedBuilder.js';
import { templatePayload } from './embedBuilder.js';
import { cardPayload } from '../lib/cardReply.js';
import { CARD_EMBED_COLOR } from '../lib/ui.js';
import { rankForLevel } from '../lib/game.js';
import { levelFromXp } from '../lib/xp.js';

// Welcome (da, 2026-12-29 gamified): ONE channel message — mention +
// banner embed + quest buttons together, no repeated welcome text
// (banner says "Congratulations on becoming a Player", embed says
// welcome + first quest). Never auto-deleted.
// Plus exactly ONE DM guide embed with the same banner.
// Leave: DM embed only, never in #chat. Autorole + join/leave log.
// No plain-text message beside the embed, no title emoji, no timestamp.
// Discord's own system join message is suppressed in bootsetup.
// Admin /welcome-test and /leave-test simulate the same messages for the
// invoker (or a chosen member) without roles or real join/leave logs.
let sendWelcomeFn, sendLeaveFn, isAdminFn;
// Catch-up module reuses the exact same welcome for missed joins.
export const welcomeApi = { send: (member) => sendWelcomeFn?.(member) };
export default {
  name: 'welcome',
  commands: [],
  register(ctx) {
    const { client, config, embed, SEP, roleOf, channelOf, log, isEnabled, isOwner, getDb, save } = ctx;
    const welcomed = new Map(); // memberId -> ts, duplicate-event guard
    const joinTimes = []; // mass-join/raid flood guard
    const mention = (guild, key) => {
      const ch = channelOf(guild, key);
      return ch ? `<#${ch.id}>` : `#${key}`;
    };
    const vars = (member) => ({ user: `<@${member.id}>`,
      username: member.user.username, server: member.guild.name,
      count: member.guild.memberCount,
      streak: getDb().users?.[member.id]?.streak ?? 0 });
    async function sendWelcome(member) {
      const g = member.guild;
      const ch = channelOf(g, 'welcome') || channelOf(g, 'intro');
      // da flow (2026-12-30): mention on top, purple game card
      // below it (JOIN THE GAME — you have spawned into the game),
      // and the /quest note under the photo (embed footer).
      let avatar = null;
      try {
        const url = member.user.displayAvatarURL?.({ extension: 'png', size: 256 });
        if (url) {
          const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
          if (res.ok) avatar = Buffer.from(await res.arrayBuffer());
        }
      } catch { /* placeholder initial on the card */ }
      const rec = getDb().users?.[member.id];
      const returning = !!(rec?.game?.goals?.length || rec?.xp > 0);
      const card = { attachment: welcomeCardPng(
        { username: member.user.username, avatar, returning,
          rank: rankForLevel(levelFromXp(rec?.xp || 0)) }),
        name: 'welcome.png' };
      // Photo embed only: mention on top, card below — no
      // footer/text repeating what the card already says.
      const payload = { content: `${member}`,
        embeds: [ctx.embed('', '', { author: false,
          image: 'attachment://welcome.png', color: CARD_EMBED_COLOR })],
        files: [card],
        allowedMentions: { parse: [], users: [member.id] } };
      if (ch?.isTextBased())
        await ch.send(payload).catch(() => null);
      await member.send({ ...payload,
        content: '',
        allowedMentions: { parse: [] } }).catch(() => {}); // DMs may be closed
    }

    async function sendLeave(member) {
      const saved = savedTemplate(getDb(), 'leave');
      if (saved) {
        await member.send(templatePayload(ctx, 'leave', saved, vars(member), member))
          .catch(() => {});
        return;
      }
      // DM only — nothing is posted in #chat when someone leaves.
      await member.send(cardPayload(ctx, { title: 'See you again',
        desc: `${SEP}\n\nSad to see you go. The door stays open.\n\n` +
        `🌱 Whenever you are ready to get a little better again, come back.\n\n${SEP}\n\n` +
        `${config.invite ? `[Click here to join again](${config.invite})` : 'The door stays open.'}`,
        components: ctx.buttons && config.invite
          ? ctx.buttons([{ kind: 'link', label: 'Join again', url: config.invite }]) : [],
      })).catch(() => {}); // DMs may be closed
    }

    sendWelcomeFn = sendWelcome;
    sendLeaveFn = sendLeave;
    isAdminFn = (member) => !!member &&
      (isOwner(member) || member.permissions.has(PermissionFlagsBits.Administrator));

    client.on(Events.GuildMemberAdd, async (member) => {
      if (!isEnabled('welcome') || member.user.bot || member.pending) return; // screening first
      const now = Date.now();
      if (now - (welcomed.get(member.id) || 0) < 60_000) return; // never twice
      welcomed.set(member.id, now);
      joinTimes.push(now);
      while (joinTimes.length && now - joinTimes[0] > 60_000) joinTimes.shift();
      const flood = joinTimes.length > 5;
      // Persist welcomed ids so offline catch-up never welcomes
      // twice — but a flood-paused welcome is NOT marked, so
      // catch-up still welcomes them later instead of never.
      const db = getDb(); db.catchup ??= {}; db.catchup.welcomed ??= [];
      if (!flood && !db.catchup.welcomed.includes(member.id))
        db.catchup.welcomed = [...db.catchup.welcomed.slice(-499), member.id];
      save();
      for (const [id, ts] of welcomed) if (now - ts > 3_600_000) welcomed.delete(id);
      const auto = await grantAutoRoles(member, roleOf);
      if (auto.errors.length)
        await log(member.guild, 'auto member role failed',
          `» **Member:** ${member.user.tag} (${member.id})\n\n» ${auto.errors.join('\n\n» ')}`, 'join');
      // Raid/mass join: roles + log still happen, welcome cards
      // pause so the channel is not flooded.
      if (!flood) await sendWelcome(member);
      await log(member.guild, 'member joined',
        `» **Member:** ${member.user.tag} (${member.id})\n\n» **Members now:** ${member.guild.memberCount}`, 'join');
    });
    // Membership screening: role lands when they pass, not before.
    client.on(Events.GuildMemberUpdate, async (oldM, newM) => {
      if (!isEnabled('welcome') || newM.user.bot || !oldM.pending || newM.pending) return;
      const now = Date.now();
      if (now - (welcomed.get(newM.id) || 0) < 60_000) return;
      welcomed.set(newM.id, now);
      const db = getDb(); db.catchup ??= {}; db.catchup.welcomed ??= [];
      if (!db.catchup.welcomed.includes(newM.id))
        db.catchup.welcomed = [...db.catchup.welcomed.slice(-499), newM.id];
      save();
      const auto = await grantAutoRoles(newM, roleOf);
      await sendWelcome(newM);
      if (auto.errors.length)
        await log(newM.guild, 'auto member role failed',
          `» **Member:** ${newM.user.tag} (${newM.id})\n\n» ${auto.errors.join('\n\n» ')}`, 'join');
      await log(newM.guild, 'member joined',
        `» **Member:** ${newM.user.tag} (${newM.id}) passed screening\n\n» **Members now:** ${newM.guild.memberCount}`, 'join');
    });
    client.on(Events.GuildMemberRemove, async (member) => {
      if (!isEnabled('welcome') || member.user.bot) return;
      welcomed.delete(member.id);
      const db = getDb();
      if (db.catchup?.welcomed) { db.catchup.welcomed = db.catchup.welcomed.filter(id => id !== member.id); save(); }
      await sendLeave(member);
      await log(member.guild, 'member left',
        `» **Member:** ${member.user.tag} (${member.id}) left\n\n» **Members remain:** ${member.guild.memberCount}`, 'join');
    });
  },
};
