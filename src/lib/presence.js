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
