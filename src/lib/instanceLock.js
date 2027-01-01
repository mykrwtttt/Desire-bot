// Single-instance lock check (da, 2027-01-01): data/bot.lock
// survives container restarts, and the old pid gets reused by
// an unrelated process in the new container — a plain
// "pid alive" check then blocks the bot forever. The lock
// only counts when that pid really is another Desire bot.
export const isDesireBotCmdline = (cmdline) =>
  /desire-bot[\\/]src[\\/]index\.js/.test(String(cmdline || ''));
