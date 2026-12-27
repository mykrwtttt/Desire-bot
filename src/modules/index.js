// Feature registry. Adding an upcoming feature = new file in src/modules/
// + one line here + its slash definition in src/lib/commands.js.
// Disable any feature without code change: /setup feature <name> off
// (or DISABLE_FEATURES=music,sticky seed). setup itself always stays on.
import welcome from './welcome.js';
import automod from './automod.js';
import supporter from './supporter.js';
import levels from './levels.js';
import sticky from './sticky.js';
import social from './social.js';
import tickets from './tickets.js';
import music from './music.js';
import setup from './setup.js';

// Order matters for onMessage: automod first (can stop the chain by
// returning false when it deletes), sticky last.
export const MODULES = [setup, welcome, automod, supporter, levels, sticky, social, tickets, music];
export const enabledModules = (disabled = []) =>
  MODULES.filter(m => m.name === 'setup' || !disabled.includes(m.name));
