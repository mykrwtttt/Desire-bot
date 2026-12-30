// Desire server structure — single source of truth for setup-on-boot.
// Bot finds channels/roles by name, creates what is missing, fixes
// topics/permissions/slowmodes/tags. Deletes only exact obsolete
// channels: staff #logs/#report (lib/logs.js; storage kept) and the
// removed #daily in self improvement.
export const ROLES = ['member', 'updates', 'supporter', 'mod', 'admin', 'bump', 'help helper', 'resources helper', 'partner helper', 'looking for partner',
  'rank E', 'rank D', 'rank C', 'rank B', 'rank A', 'rank S', 'rank SS'];

// perm values: true = allow, false = deny (for @everyone)
const read = { view: true, history: true, reactions: true, externalEmoji: true, send: false, threads: false, threadSend: false, appCommands: false };
const post = { view: true, history: true, reactions: true, externalEmoji: true, send: true, threads: true, threadSend: true, attach: true, embed: true, appCommands: true };
const forum = { view: true, history: true, reactions: true, externalEmoji: true, send: true, threads: true, threadSend: true, attach: true, embed: true, appCommands: true };
const staff = { view: false };

export const STRUCTURE = [
  { category: 'start', channels: [
    { name: 'entrance', type: 'text', topic: 'Start here. Rules, server map, guide and tickets.', perms: read },
    { name: 'news', type: 'text', topic: 'Server updates and announcements.', perms: read },
    { name: 'intro', type: 'text', topic: 'Introduce yourself: name, goal, current problem. No links — links only in #promotion.', perms: post },
    { name: 'ranks', type: 'text', topic: 'Rank upgrades are announced here.', perms: read },
    { name: 'lvl', type: 'text', topic: 'Level ups land here. Keep going.', perms: read },
    { name: 'bump', type: 'text', topic: 'Bump the server here and help Desire grow.', slowmode: 5,
      perms: { ...post, appCommands: true } },
  ]},
  { category: 'social', channels: [
    { name: 'chat', type: 'text', topic: 'Talk here. Daily goals, wins, random thoughts. No links — links only in #promotion.', perms: post },
    { name: 'cmds', type: 'text', topic: 'Bot commands here. /report for tickets.', perms: { ...post, appCommands: true } },
    // Guild invites land here (da, 2026-12-30): read-only like
    // quest/ranks announcements — bot posts invite cards, members
    // read/react. Member posting would bury invites in clutter.
    { name: 'guild', type: 'text', topic: 'Guild invites land here. Make a group with friends and level up together. /guild create, /guild join in #cmds.', perms: read },
  ]},
  { category: 'self improvement', channels: [
    { name: 'advice', type: 'forum',
      topic: 'Ask for advice and second opinions. Be specific, be kind. No links — links only in #promotion.',
      guidelines: 'Ask for advice and second opinions on study, fitness, habits and life decisions. Be specific about your situation and what you have tried. Be kind. No links here — links are allowed only in #promotion. For medical, legal or emergency problems, contact a qualified professional or emergency service.',
      tags: ['study', 'fitness', 'habits', 'life', 'second opinion'], perms: forum },
    { name: 'quest', type: 'text', topic: 'Your daily quest list comes here with your name. Finish the list with proof, get XP and coins. /quest in #cmds to start.', slowmode: 5, perms: post },
    { name: 'progress', type: 'text', topic: 'Post a progress photo here — only photos count for the streak. No links.', slowmode: 0, perms: post },
    { name: 'help', type: 'forum', topic: 'Dedicated channel for help, advice, and second opinions. Others will help you and guide you.',
      guidelines: 'Ask for help with study, fitness, habits or life problems. Explain what you tried. No links here — links are allowed only in #promotion. Attach a photo or file if it helps explain the problem.',
      tags: ['advice', 'second opinion', 'study', 'fitness', 'habits'], perms: forum },
    { name: 'resources', type: 'forum', topic: 'Free resources, courses and guides shared by members. No links — links only in #promotion.',
      guidelines: 'Share free resources, courses and guides: write the name, what it covers, who it helps, and attach a photo or file if you can. No links here — links are allowed only in #promotion.',
      tags: ['study', 'fitness', 'habits', 'courses', 'guides'], perms: forum },
    { name: 'partner', type: 'forum', topic: 'Find your accountability partner. Post what you are working on and grow together.',
      guidelines: 'Post what you are working on, your goal, and when you study or train. No links here — links are allowed only in #promotion.',
      tags: ['study', 'fitness', 'habits', 'accountability'], perms: forum },
    { name: 'promotion', type: 'text',
      topic: 'Share your server, social or project link here only. One post every 24 hours.',
      slowmode: 30, perms: post },
  ]},
  { category: 'voice', channels: [
    { name: 'lounge', type: 'voice', perms: { view: true, connect: true, speak: true, stream: true } },
    { name: 'focus', type: 'voice', perms: { view: true, connect: true, speak: false, soundboard: false, stream: false } },
  ]},
  // Staff logs, one job each. General #logs / #report were duplicates
  // and are deleted on boot (see lib/logs.js) — never recreate them.
  // #storage stays: private staff storage.
  { category: 'staff', channels: [
    { name: 'mod-logs', type: 'text', topic: 'Ban, kick, timeout, warn, purge, automod and ticket summaries.', perms: staff, staffOnly: true },
    { name: 'message-logs', type: 'text', topic: 'Deleted and edited message logs.', perms: staff, staffOnly: true },
    { name: 'join-logs', type: 'text', topic: 'Member join and leave logs.', perms: staff, staffOnly: true },
    { name: 'voice-logs', type: 'text', topic: 'Voice join, leave and move logs.', perms: staff, staffOnly: true },
    { name: 'bot-logs', type: 'text', topic: 'Bot startup, setup, catch-up and errors.', perms: staff, staffOnly: true },
    { name: 'transcripts', type: 'text', topic: 'Saved ticket transcripts. Staff only.', perms: staff, staffOnly: true },
    { name: 'storage', type: 'text', topic: 'Staff storage. Private.', perms: staff, staffOnly: true },
  ]},
  // Last category: only /report ticket channels live here. Private —
  // @everyone cannot see it; each ticket channel has its own overwrites
  // for its owner + staff + bot.
  { category: 'tickets', channels: [], private: true },
];
export const styledCategory = (name) => `《 ${name} 》`;
// Decoration-proof name: ﹒entrance -> entrance, ﹒mod-logs -> mod-logs,
// ~ 𝘁𝗶𝗰𝗸𝗲𝘁𝘀 -> tickets (NFKD turns the bold letters back to ascii).
export const normalizeName = (s) => String(s || '').normalize('NFKD')
  .toLowerCase().replace(/[《》]/g, '').trim().replace(/\s+/g, ' ')
  .replace(/^[^a-z0-9]+/, '').replace(/[^a-z0-9]+$/, '');

// Removed channel cleanup: exact #daily, only inside self improvement.
export const isRemovedDailyChannel = (ch, selfImprovementCategoryId) =>
  !!ch && ch.parentId === selfImprovementCategoryId &&
  normalizeName(ch.name) === 'daily';
