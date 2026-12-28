import { applySetting, CHANNEL_KEYS, ROLE_KEYS, FEATURE_KEYS, VALUE_DEFS } from '../lib/settings.js';

// /setup — owner only. Channels, roles, values, features: sab yahi se set
// hota hai, code me kuch hardcode ni. Har change data/config.json me save.
export default {
  name: 'setup',
  commands: ['setup'],
  async onCommand(interaction, ctx) {
    const { config, embed, SEP, channelOf, roleOf, isOwner, saveSettings } = ctx;
    if (!isOwner(interaction.member))
      return interaction.reply({ ephemeral: true, embeds: [embed('⚙️ setup', 'Ye sirf owner ke liye hai.')] });
    const sub = interaction.options.getSubcommand();
    const done = (msg) => {
      const saved = saveSettings();
      return interaction.reply({ ephemeral: true, embeds: [embed('⚙️ setup', msg + (saved ? '\n\n» Saved ✅' : '\n\n» Save fail — disk check karo'))] });
    };
    if (sub === 'show') {
      const guild = interaction.guild;
      const chLines = CHANNEL_KEYS.map(k => {
        const c = channelOf(guild, k);
        return `» ${k}: ${c ? `<#${c.id}>` : 'not set'}${config.channels[k].id ? '' : ' (name match)'}`;
      });
      const roleLines = ROLE_KEYS.map(k => {
        const r = roleOf(guild, k);
        return `» ${k}: ${r ? `<@&${r.id}>` : 'not set'}${config.roles[k].id ? '' : ' (name match)'}`;
      });
      const valLines = Object.entries(VALUE_DEFS).map(([k, d]) =>
        `» ${k}: ${String(config[d.field] ?? '').slice(0, 60) || '(empty)'}`);
      const featLines = FEATURE_KEYS.map(k => `» ${k}: ${config.disabledFeatures.includes(k) ? 'off' : 'on'}`);
      return interaction.reply({ ephemeral: true, embeds: [embed('⚙️ setup',
        `${SEP}\n**channels**\n${chLines.join('\n')}\n${SEP}\n**roles**\n${roleLines.join('\n')}` +
        `\n${SEP}\n**values**\n${valLines.join('\n')}\n${SEP}\n**features**\n${featLines.join('\n')}` +
        `\n${SEP}\n» xp-exclude: ${config.xpExcludeIds.map(id => `<#${id}>`).join(' ') || 'none'}`)] });
    }
    if (sub === 'channel') {
      const key = interaction.options.getString('key', true);
      const ch = interaction.options.getChannel('channel', true);
      const r = applySetting(config, 'channel', key, ch.id);
      return r.ok ? done(`${key} = <#${ch.id}>`) : interaction.reply({ ephemeral: true, embeds: [embed('⚙️ setup', r.error)] });
    }
    if (sub === 'role') {
      const key = interaction.options.getString('key', true);
      const role = interaction.options.getRole('role', true);
      const r = applySetting(config, 'role', key, role.id);
      return r.ok ? done(`${key} = <@&${role.id}>`) : interaction.reply({ ephemeral: true, embeds: [embed('⚙️ setup', r.error)] });
    }
    if (sub === 'value') {
      const key = interaction.options.getString('key', true);
      const r = applySetting(config, 'value', key, interaction.options.getString('value', true));
      return r.ok ? done(`${key} = ${String(r.value).slice(0, 80)}`) : interaction.reply({ ephemeral: true, embeds: [embed('⚙️ setup', r.error)] });
    }
    if (sub === 'feature') {
      const key = interaction.options.getString('key', true);
      const on = interaction.options.getString('state', true) === 'on';
      const r = applySetting(config, 'feature', key, on);
      return r.ok ? done(`${key}: ${on ? 'on' : 'off'}`) : interaction.reply({ ephemeral: true, embeds: [embed('⚙️ setup', r.error)] });
    }
    if (sub === 'xp-exclude') {
      const ch = interaction.options.getChannel('channel', true);
      const add = interaction.options.getString('action', true) === 'add';
      const set = new Set(config.xpExcludeIds);
      if (add) set.add(ch.id); else set.delete(ch.id);
      config.xpExcludeIds = [...set];
      return done(`xp-exclude ${add ? 'add' : 'remove'} <#${ch.id}>`);
    }
    if (sub === 'clear-channel' || sub === 'clear-role') {
      const kind = sub === 'clear-channel' ? 'channel' : 'role';
      const key = interaction.options.getString('key', true);
      const r = applySetting(config, kind, key, '');
      return r.ok ? done(`${kind} ${key} clear (name match chalega)`) : interaction.reply({ ephemeral: true, embeds: [embed('⚙️ setup', r.error)] });
    }
    return interaction.reply({ ephemeral: true, embeds: [embed('⚙️ setup', 'Unknown setup option.')] });
  },
};
