import { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder } from 'discord.js';
import { profileData, HELPER_ROLE_KEYS, fetchCardPhoto, photoHash, isGif } from '../lib/profile.js';
import { progressBar, pct, UI_BUTTONS, actionButton, rankLines } from '../lib/ui.js';
import { levelFromXp, levelProgress } from '../lib/xp.js';
import { effectiveStreak, effectiveBest } from '../lib/streak.js';
import { istDateString } from '../lib/social.js';
import { rankForLevel, nextRank, SHOP, ownedPerks, setPerkValue,
  perkValueText, PERK_LIMITS, rankLabel, prestigeSuffix } from '../lib/game.js';
import { emptyState } from '../lib/ui.js';
import { withRenderSlot } from '../lib/renderQueue.js';
import { hunterCardPng, profileEditCardPng } from '../lib/playerCard.js';
import { leaderboardPayload, shopPayload } from '../lib/systemPages.js';
import { cardPayload } from '../lib/cardReply.js';
import { streakFrameCardPng } from '../lib/playerCard.js';

// /profile show [user] — hunter card photo only, shop perks
// rendered on it. /profile edit, bought state (da design,
// 2026-12-30): your /profile card preview on TOP, below it one
// owner-locked button per bought perk opening a modal; saving
// re-renders that same message's top card with the new value.
// Nothing bought = purple edit card + shop button only, no
// hunter/profile preview image (da, 2026-12-30).
// Buttons (streak / leaderboard / profile) are handled here too:
// ephemeral replies, no mentions.
async function fetchAvatar(user) {
  try {
    const url = user?.displayAvatarURL?.({ extension: 'png', size: 256 });
    if (url) {
      const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (res.ok) return Buffer.from(await res.arrayBuffer());
    }
  } catch { /* silhouette stays */ }
  return null;
}
async function renderProfile(interaction, ctx, target) {
  return withRenderSlot(() => renderProfileInner(interaction, ctx, target));
}
async function renderProfileInner(interaction, ctx, target) {
  const guild = interaction.guild;
  const member = guild?.members.cache.get(target.id)
    || await guild?.members.fetch(target.id).catch(() => null);
  const heldRole = (key) => {
    const r = ctx.roleOf(guild, key);
    return !!(r && member?.roles.cache.has(r.id));
  };
  const d = profileData(ctx.getDb(), target.id, {
    today: istDateString(),
    target: { helpMessages: ctx.config.supporterHelpTarget, learnPosts: ctx.config.supporterLearnTarget },
    held: {
      supporter: heldRole('supporter'),
      lookingPartner: heldRole('looking-partner'),
      helpers: HELPER_ROLE_KEYS.filter(k => heldRole(k)),
    },
  });
  const game = ctx.getDb().users[target.id]?.game || {};
  const card = game.card || {};
  const avatar = await fetchAvatar(target);
  // Bought photo replaces the avatar; a dead link falls back to
  // the avatar instead of breaking the card.
  let photo = card.photo ? await fetchCardPhoto(card.photo) : null;
  if (photo && card.photoHash && photoHash(photo) !== card.photoHash)
    photo = null; // source changed since approval: pause it
  const prog = levelProgress(d.xp);
  const rank = rankForLevel(d.level);
  const prestige = Number(card.prestige) || 0;
  const notStarted = !d.xp && !d.streak && !(game.questsDone > 0) &&
    !(game.goals?.length);
  const png = hunterCardPng({ username: target.username, level: d.level,
    rank: rankLabel(rank, prestige), streak: d.streak, xp: prog.intoLevel,
    xpNext: prog.intoLevel + prog.neededForNext,
    coins: game.coins || 0, avatar, photo,
    bio: card.bio || '', title: card.title || '',
    colour: card.colour ?? null, ring: card.ring ?? null,
    prestige, notStarted,
    guild: game.guild ? ctx.getDb().guilds?.[game.guild]?.name || '' : 'No guild yet' });
  // Clickable text beside the card (audit 134/54): the image
  // cannot carry links or mentions, and the server owner's
  // nickname cannot show their rank — this embed does both.
  const mention = (key) => {
    const ch = ctx.channelOf?.(guild, key);
    return ch ? `<#${ch.id}>` : `#${key}`;
  };
  const guildName = game.guild
    ? ctx.getDb().guilds?.[game.guild]?.name || '' : '';
  const desc = notStarted
    ? emptyState(`${target.username} has not started yet.`,
        `run \`/quest\` in ${mention('cmds')} to pick goals and start Day 1.`)
    : `${ctx.SEP}\n\n» **Rank ${rankLabel(rank, prestige)}**${prestigeSuffix(rank, prestige)} · Level ${d.level} · ${d.xp} XP\n\n» Streak: **Day ${d.streak}** · Coins: **${game.coins || 0}**${guildName ? ` · Guild: **${guildName}**` : ''}\n\n» Next step: today's quest in ${mention('cmds')} (\`/quest\`), proof photo in ${mention('progress')}.\n\n${ctx.SEP}`;
  return { files: [{ attachment: png, name: 'hunter-card.png' }],
    embeds: [ctx.embed(`${target.username} · Rank ${rankLabel(rank, prestige)}`,
      desc, { image: 'attachment://hunter-card.png' })] };
}

// /profile edit payload. Bought: ONLY the hunter card (top) +
// one Edit button per bought perk below it — no embed/text above
// the card; the preview is needed there to see edits land.
// Nothing bought: ONLY the purple edit card embed + shop
// button — no hunter/profile preview image. edit=true
// re-renders the same message after a modal save:
// attachments: [] drops the old card image so the new one
// replaces it instead of stacking.
async function editPayload(interaction, ctx, { edit = false } = {}) {
  const user = interaction.user;
  const rec = ctx.getDb().users[user.id] || {};
  const owned = ownedPerks(rec).filter(perk => !perk.repeatable);
  if (owned.length) {
    const profile = await renderProfile(interaction, ctx, user);
    return {
      content: '',
      allowedMentions: { parse: [] },
      embeds: [],
      ...(edit ? { attachments: [] } : {}),
      files: profile.files,
      components: ctx.buttons ? ctx.buttons(owned.map(perk => actionButton(
        `profile:edit:${perk.id}:${user.id}`,
        `Edit ${perk.name.replace('Card ', '')}`))) : [],
    };
  }
  const coins = rec.game?.coins || 0;
  const avatar = await fetchAvatar(user);
  return {
    allowedMentions: { parse: [] },
    embeds: [ctx.embed('profile edit',
      emptyState('You have bought nothing you can edit yet.',
        'buy a card perk in `/coins shop` — bio, title, colour, ring or photo — then edit it here any time for free.'),
      { image: 'attachment://profile-edit.png' })],
    files: [{ attachment: profileEditCardPng({ username: user.username,
      avatar, owned, coins }), name: 'profile-edit.png' }],
    components: ctx.buttons
      ? ctx.buttons([actionButton(`profile:shop:${user.id}`,
          'Open coin shop', 'Primary')]) : [],
  };
}

const PERK_LABEL = {
  bio: 'Your card bio (one line about you)',
  title: 'Your card title, like Night Owl',
  colour: 'Card colour hex, like #7c5cff',
  ring: 'Ring colour hex, like #7c5cff',
  photo: 'Photo link (https image, square works best)',
};

export default {
  name: 'profile',
  commands: ['profile'],
  async onCommand(interaction, ctx) {
    const sub = interaction.options.getSubcommand?.(false) || 'show';
    if (sub === 'edit') {
      if (interaction.deferReply) {
        await interaction.deferReply({ flags: 64 }).catch(() => {});
        return interaction.editReply(await editPayload(interaction, ctx));
      }
      return interaction.reply({ flags: 64,
        ...(await editPayload(interaction, ctx)) });
    }
    const target = interaction.options.getUser?.('user') || interaction.user;
    if (target.bot)
      return interaction.reply(cardPayload(ctx, { flags: 64, title: 'profile',
        desc: 'Bots do not have a Desire profile. Try a member instead.' }));
    // Defer first: a slow card-photo host must not eat the
    // 3-second reply window and look like a failed command.
    await interaction.deferReply?.();
    const payload = await renderProfile(interaction, ctx, target);
    return interaction.deferred || interaction.editReply
      ? interaction.editReply({ allowedMentions: { parse: [] }, ...payload })
      : interaction.reply({ allowedMentions: { parse: [] }, ...payload });
  },
  async onButton(interaction, ctx) {
    const id = interaction.customId || '';
    // Profile edit buttons: profile:edit:<perk>:<owner>,
    // profile:shop:<owner> — owner-locked.
    const editBtn = /^profile:(edit|shop)(?::([a-z]+))?:([^:]+)$/.exec(id);
    if (editBtn) {
      const [, action, perkId, ownerId] = editBtn;
      if (ownerId !== interaction.user.id) {
        await interaction.reply(cardPayload(ctx, { flags: 64,
          title: 'profile edit',
          desc: 'This profile belongs to someone else. Run `/profile edit` for your own.' }));
        return true;
      }
      if (action === 'shop') {
        const rec = ctx.user(interaction.user.id);
        await interaction.deferUpdate();
        await interaction.editReply(await shopPayload(ctx,
          rec.game?.coins || 0, 0, { ownerId: interaction.user.id,
            owned: ownedPerks(rec).map(x => x.id) }));
        return true;
      }
      const perk = SHOP.find(p => p.id === perkId);
      if (!perk) return false;
      const rec = ctx.getDb().users[interaction.user.id] || {};
      if (!ownedPerks(rec).some(x => x.id === perkId)) {
        await interaction.reply(cardPayload(ctx, { flags: 64,
          title: 'profile edit',
          desc: `You have not bought **${perk.name}** yet. Buy it in \`/coins shop\`, then edit it here for free.` }));
        return true;
      }
      const nonce = Date.now().toString(36);
      const g = (ctx.user(interaction.user.id).game ??= {});
      g.modalNonce = { ...(g.modalNonce || {}), [perkId]: nonce };
      ctx.save?.();
      const modal = new ModalBuilder()
        .setCustomId(`profile:edit:${perkId}:${ownerId}:${nonce}`)
        .setTitle(`Edit ${perk.name}`)
        .addComponents(new ActionRowBuilder().addComponents(
          new TextInputBuilder().setCustomId('value')
            .setLabel(PERK_LABEL[perkId])
            .setStyle(perkId === 'bio'
              ? TextInputStyle.Paragraph : TextInputStyle.Short)
            .setRequired(false) // empty = remove from card
            .setMaxLength(PERK_LIMITS[perkId])
            .setValue(perkValueText(rec, perkId).slice(0, PERK_LIMITS[perkId]))));
      await interaction.showModal(modal);
      return true;
    }
    if (id !== UI_BUTTONS.leaderboard &&
        !id.startsWith('ui:streak:') && !id.startsWith('ui:profile:')) return false;
    const db = ctx.getDb();
    const reply = (title, desc, extra = {}) => interaction.reply({
      allowedMentions: { parse: [] }, flags: 64,
      files: [{ attachment: streakFrameCardPng({
        username: target.username, count, best,
        doneToday: raw.lastDate === today }), name: 'streak-card.png' }],
      embeds: [ctx.embed(title, desc,
        { image: 'attachment://streak-card.png' })], ...extra });
    if (id === UI_BUTTONS.leaderboard) {
      await interaction.deferReply?.({ flags: 64 }).catch(() => {});
      const payload = await leaderboardPayload(ctx, db, interaction.user.id, 0);
      await (interaction.deferred ? interaction.editReply(payload)
        : interaction.reply({ flags: 64, ...payload }));
      return true;
    }
    const targetId = id.split(':')[2];
    const target = ctx.client.users.cache.get(targetId)
      || await ctx.client.users.fetch(targetId).catch(() => null)
      || interaction.user;
    if (id.startsWith('ui:profile:')) {
      await interaction.deferReply?.({ flags: 64 }).catch(() => {});
      const payload = await renderProfile(interaction, ctx, target);
      await (interaction.deferred
        ? interaction.editReply({ allowedMentions: { parse: [] }, ...payload })
        : interaction.reply({ allowedMentions: { parse: [] }, flags: 64, ...payload }));
      return true;
    }
    const raw = db.users?.[target.id]?.progressStreak || { count: 0, best: 0, lastDate: null };
    const today = istDateString();
    const count = effectiveStreak(raw, today);
    const best = effectiveBest(raw, today);
    await reply(`${target.username} · streak`,
      count
        ? `${ctx.SEP}\n\n**Day ${count}** ${raw.lastDate === today ? '(done for today)' : '(post a photo in #progress today)'}\n\n» Best streak: **${best} days**\n\n${ctx.SEP}`
        : emptyState('Your streak has not started yet.',
            "post today's progress photo in #progress — that makes **Day 1**."),
      { components: ctx.buttons ? ctx.buttons([
          actionButton(UI_BUTTONS.profile(target.id), 'Profile'),
          actionButton(UI_BUTTONS.leaderboard, 'Leaderboard'),
          ...(ctx.channelButtons ? ctx.channelButtons(interaction.guild, [['Post progress', 'progress']]) : []),
        ]) : [] });
    return true;
  },
  async onModal(interaction, ctx) {
    const m = /^profile:edit:([a-z]+):([^:]+)(?::([^:]+))?$/
      .exec(interaction.customId || '');
    if (!m) return false;
    const [, perkId, ownerId, nonce] = m;
    const rec0 = ctx.getDb().users[interaction.user.id];
    if (nonce && rec0?.game?.modalNonce?.[perkId] &&
        rec0.game.modalNonce[perkId] !== nonce) {
      await interaction.reply(cardPayload(ctx, { flags: 64,
        title: 'profile edit',
        desc: 'This edit window expired or a newer one replaced it, so nothing was changed. Reopen it below — it starts from your current value.',
        components: ctx.buttons ? ctx.buttons([actionButton(
          `profile:edit:${perkId}:${interaction.user.id}`,
          'Reopen edit window', 'Primary')]) : [] }));
      return true;
    }
    // Photo check + card re-render can pass 3s: acknowledge
    // first when this submit is not editing a message in place.
    let deferred = false;
    if (!interaction.isFromMessage?.() && interaction.deferReply) {
      deferred = true;
      await interaction.deferReply({ flags: 64 }).catch(() => {});
    }
    if (ownerId !== interaction.user.id) {
      await interaction.reply(cardPayload(ctx, { flags: 64,
        title: 'profile edit',
        desc: 'This profile belongs to someone else. Run `/profile edit` for your own.' }));
      return true;
    }
    const value = interaction.fields.getTextInputValue('value');
    let photoBuf = null;
    if (perkId === 'photo' && value.trim()) {
      photoBuf = await fetchCardPhoto(value);
      if (!photoBuf || isGif(photoBuf)) {
        await interaction.reply(cardPayload(ctx, { flags: 64,
          title: 'profile edit',
          desc: photoBuf
            ? 'GIF photos are not supported on the card — use a PNG or JPG image link. Your card was not changed.'
            : 'That photo link did not load as an image, so your card was not changed. Use a direct https image link.' }));
        return true;
      }
    }
    const rec = ctx.user(interaction.user.id);
    const r = setPerkValue(rec, perkId, value);
    if (r.ok && perkId === 'photo') {
      rec.game.card.photoHash = photoBuf ? photoHash(photoBuf) : null;
      if (!photoBuf) delete rec.game.card.photoHash;
    }
    if (!r.ok) {
      await interaction.reply(cardPayload(ctx, { flags: 64,
        title: 'profile edit',
        desc: r.reason === 'not-owned'
          ? 'You have not bought that perk yet. Buy it in `/coins shop` first.'
          : 'That value does not work. Bio/title: short text. Colour/ring: hex like #7c5cff. Photo: https image link.' }));
      return true;
    }
    ctx.save();
    // Saved first, then the SAME message re-renders: top card
    // shows the new value right away, buttons stay below it.
    // The saved value is what every later /profile show renders.
    const fromMessage = !!interaction.isFromMessage?.();
    const payload = await editPayload(interaction, ctx,
      { edit: fromMessage });
    if (fromMessage) await interaction.update(payload);
    else if (deferred) await interaction.editReply(payload);
    else await interaction.reply({ flags: 64, ...payload });
    return true;
  },
};
