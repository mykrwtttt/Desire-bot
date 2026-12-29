// /test guided — staff-only simulation of the whole guided game flow.
// Pure data + navigation (no discord.js, no store writes): running the
// test never saves XP, coins, streak, rank or guild, and never changes
// a nickname or role. Each step says what a new user sees and what the
// user has to do, in plain English.
export const GUIDED_STEPS = [
  { id: 'join', title: 'Join notification',
    sees: 'NOTIFICATION — Congratulations on becoming a Player.\nThe welcome banner, a short welcome message, and two buttons: Start quest and Read rules.',
    does: 'Tap Start quest. Nothing else is asked yet — one small first step.' },
  { id: 'setup', title: 'Quest setup',
    sees: 'First /quest lets them tap as many goals as they like (card stays open), then Start quest gives the quest card right away. Later /quest shows today\'s list and /quest-list changes goals from tomorrow.',
    does: 'Tap goals to pick them, tap again to remove one, then Start quest. The daily quest is made from the picked goals.' },
  { id: 'quest', title: 'First quest',
    sees: 'In the quest channel, a notification with their name: today\'s quest, the reward (+50 XP, +20 coins) and where to post proof.',
    does: 'Read the quest and do that one small thing today.' },
  { id: 'progress', title: 'Progress proof',
    sees: 'A reminder to post one progress photo in #progress. The same photo twice does not count — proof has to be real.',
    does: 'Post today\'s photo. That is the whole check-in, no long form.' },
  { id: 'xp', title: 'XP and penalty',
    sees: 'Quest complete: +XP, coins and streak +1. Quest missed: -20 XP penalty, streak restarts, and a new quest comes tomorrow. No shame message.',
    does: 'Nothing to claim by hand — the photo proof gives the reward by itself.' },
  { id: 'rank', title: 'Rank in the name',
    sees: 'Their name shows the rank for everyone: Mayank [E Rank], growing slowly up to [S Rank]. Only the bot sets this name, so nobody can fake a rank.',
    does: 'Keep finishing quests. Level and rank rise slowly by themselves.' },
  { id: 'profile', title: 'Profile card',
    sees: '/profile show: hunter card with photo, name, rank, level, XP bar, streak, coins and guild. The card updates itself and can be shared as a flex.',
    does: 'Run /profile show any time to see everything in one place. /profile edit changes bought card perks for free.' },
  { id: 'coins', title: 'Coins and shop',
    sees: 'Coins come from quests, bump and vote. /coins shop sells card perks: bio, title, colour, ring and photo for the profile card.',
    does: 'Earn coins by showing up, then spend them on a perk with /coins buy.' },
  { id: 'guild', title: 'Guild',
    sees: '/guild create or join: a small group with friends. Guild XP grows when members finish quests, so the group levels up together.',
    does: 'Make or join one guild and invite a friend with /guild invite.' },
  { id: 'end', title: 'End of the test',
    sees: 'For a real new user all of this happens by itself, one guided step at a time. This test saved nothing: no XP, coins, streak, rank, guild, nickname or role was changed.',
    does: 'Tap Restart to run it again, or Stop to close the test.' },
];

export const clampStep = (step) =>
  Math.max(0, Math.min(GUIDED_STEPS.length - 1, step | 0));

// action: next | back | restart | stop. Returns the new step index,
// or -1 for stop (session closed).
export function nextStep(step, action) {
  if (action === 'stop') return -1;
  if (action === 'restart') return 0;
  if (action === 'next') return clampStep(clampStep(step) + 1);
  if (action === 'back') return clampStep(clampStep(step) - 1);
  return clampStep(step);
}

export function stepText(step) {
  const i = clampStep(step);
  const s = GUIDED_STEPS[i];
  return {
    title: `[test] Step ${i + 1} of ${GUIDED_STEPS.length} — ${s.title}`,
    description:
      `**What the user sees**\n${s.sees}\n\n**What the user does**\n${s.does}`,
    footer: 'Test only — nothing is saved.',
  };
}
