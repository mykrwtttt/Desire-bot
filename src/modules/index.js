// Feature registry. Adding an upcoming feature = new file in src/modules/
// + one line here + its slash definition in src/lib/commands.js.
// Disable any feature via DISABLE_FEATURES=music,sticky env seed.
// Settings are hardcoded/stateless defaults (no /setup command).
import welcome from './welcome.js';
import automod from './automod.js';
import supporter from './supporter.js';
import levels from './levels.js';
import sticky from './sticky.js';
import social from './social.js';
import tickets from './tickets.js';
import music from './music.js';
import bootsetup from './bootsetup.js';
import moderation from './moderation.js';
import rules from './rules.js';
import logs from './logs.js';
import streak from './streak.js';
import forum from './forum.js';
import catchup from './catchup.js';
import translate from './translate.js';
import profile from './profile.js';
import templateReply from './templateReply.js';
import embedBuilder from './embedBuilder.js';
import game from './game.js';
import guidedTest from './guidedTest.js';

// Order matters for onMessage: automod first (can stop the chain by
// returning false when it deletes), sticky last.
export const MODULES = [bootsetup, rules, logs, welcome, embedBuilder, automod, moderation, supporter, levels, streak, translate, sticky, social, tickets, music, forum, catchup, profile, game, guidedTest, templateReply];
export const enabledModules = (disabled = []) =>
  MODULES.filter(m => ['bootsetup'].includes(m.name) || !disabled.includes(m.name));
