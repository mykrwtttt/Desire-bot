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
