import { logger } from './logger.js';
// Bot presence: streaming activity (purple streaming badge) with a
// custom status line. Streaming requires a valid Twitch/YouTube URL.
export const PRESENCE = {
  status: 'online',
  activities: [{
    name: 'made with love by mykrwt',
    type: 1, // ActivityType.Streaming
    url: 'https://twitch.tv/mykrwt',
  }],
};

export function applyPresence(client) {
  client.user?.setPresence(PRESENCE);
}

// Status rotation (da, 2026-12-30): the streaming line cycles
// every 3 minutes so the member list quietly shows what Desire
// is about — quest, streak, progress, focus, help, invite.
export const STATUS_ROTATION = [
  '/help · Desire | Self Improvement',
  'your daily quest is waiting · /quest',
  'Day 1 streak starts in #progress',
  'no proof, no XP',
  'build your streak · level up together',
  'silent focus · study together',
  'stuck? ask in #help',
  'small steps every day',
  'join us · discord.gg/ZUUQAH487w',
  'made with love by mykrwt',
];
export const STATUS_INTERVAL_MS = 3 * 60 * 1000; // 3 minutes
const STATUS_MIN_INTERVAL_MS = 2 * 60 * 1000; // rate-limit floor

export const presenceAt = (i) => ({
  status: 'online',
  activities: [{
    name: STATUS_ROTATION[((i % STATUS_ROTATION.length) + STATUS_ROTATION.length) % STATUS_ROTATION.length],
    type: 1, // ActivityType.Streaming
    url: 'https://twitch.tv/mykrwt',
  }],
});

// Applies the first status now, then rotates on a simple timer.
// Returns a stop() handle; the timer is unref'd so it never keeps
// the process alive on shutdown. A failed update is logged and the
// rotation carries on with the next line.
export function startPresenceRotation(client, intervalMs = STATUS_INTERVAL_MS) {
  let i = 0;
  const apply = () => {
    try { client.user?.setPresence(presenceAt(i)); }
    catch (e) { logger.error('bot', 'presence rotation failed:', e.message); }
    i = (i + 1) % STATUS_ROTATION.length;
  };
  apply();
  const timer = setInterval(apply, Math.max(STATUS_MIN_INTERVAL_MS, intervalMs || STATUS_INTERVAL_MS));
  timer.unref?.();
  return { stop: () => clearInterval(timer) };
}

// Bot profile bio (application description), set on boot via API.
export const APP_DESCRIPTION =
  'Serving at Desire | Self Improvement\n' +
  'Silent focus, advice, help and progress.\n' +
  'https://discord.gg/ZUUQAH487w';

export async function applyAppDescription(client) {
  try {
    const app = await client.application?.fetch();
    if (app && app.description !== APP_DESCRIPTION)
      await app.edit({ description: APP_DESCRIPTION });
  } catch (e) { logger.error('bot', 'app description edit failed:', e.message); }
}
