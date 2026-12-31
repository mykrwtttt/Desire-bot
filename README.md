# Desire bot

Custom Discord bot for Desire | Self Improvement.
Gamified self-improvement: daily quests from your onboarding
goals, proof photos, XP, ranks E to SS, streaks and hunter
profile cards. Member commands: /quest, /profile, /leaderboard,
/streak, /help and /report.

Node.js + discord.js. Hosted on HostMyBot.
Start: `npm start` (needs DISCORD_TOKEN in the host env).
Tests: `npm test`.

Server structure is owner-managed; the bot finds channels and roles
by name and never reorders or recreates the template.
Member links are not allowed anywhere.
