import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMBED_TYPES, defaultTemplate, cleanTemplate, savedTemplate,
  saveTemplate, resetTemplate, renderTemplate, parseColour,
  cleanButtons, isImageUpload,
} from '../src/lib/embedBuilder.js';
import { COMMANDS } from '../src/lib/commands.js';
import { COMMAND_ACCESS, PERM, canUseCommand } from '../src/lib/access.js';

test('embed defaults: welcome banner, leave eliminated, greet quest', () => {
  assert.deepEqual(EMBED_TYPES, ['welcome', 'leave', 'greet']);
  const w = defaultTemplate('welcome');
  assert.equal(w.image, 'banner');
  assert.match(w.description, /first quest/i);
  assert.doesNotMatch(w.description, /welcome to the server/i); // no repeat
  assert.match(defaultTemplate('leave').title, /eliminated/i);
  assert.match(defaultTemplate('greet').description, /first quest/i);
});

test('embed clean: mass mentions blocked, colour, buttons, image', () => {
  const t = cleanTemplate('welcome', {
    title: 'Hi @everyone <@&123>', description: 'yo @here',
    color: '#2B6CB0', image: 'javascript:alert(1)', thumbnail: 'avatar',
    buttons: [{ label: 'Go', url: 'https://example.com' },
      { label: 'Bad', url: 'ftp://x' }, { label: 'Third', url: 'https://e.com' }],
  });
  assert.doesNotMatch(t.title + t.description, /@(everyone|here)\b|<@&/);
  assert.equal(t.color, 0x2b6cb0);
  assert.equal(t.image, ''); // non-http image dropped
  assert.equal(t.thumbnail, 'avatar');
  assert.equal(t.buttons.length, 2);
  assert.equal(parseColour('gold'), 0xf1c40f);
  assert.equal(parseColour('nope'), null);
  assert.equal(cleanButtons(null).length, 0);
});

test('embed save/reset/render placeholders', () => {
  const db = {};
  assert.equal(savedTemplate(db, 'welcome'), null);
  saveTemplate(db, 'welcome', { title: 'Hi {username}',
    description: '{user} joined {server}, player {count}, streak {streak}' });
  const saved = savedTemplate(db, 'welcome');
  const out = renderTemplate(saved, { user: '<@9>', username: 'da',
    server: 'Desire', count: 19, streak: 3 });
  assert.equal(out.title, 'Hi da');
  assert.equal(out.description, '<@9> joined Desire, player 19, streak 3');
  assert.equal(saveTemplate(db, 'nope', {}), null);
  resetTemplate(db, 'welcome');
  assert.equal(savedTemplate(db, 'welcome'), null);
});

test('embed upload check: image only, size capped', () => {
  assert.ok(isImageUpload({ contentType: 'image/png', size: 1000, url: 'https://cdn/x.png' }));
  assert.equal(isImageUpload({ contentType: 'text/plain', size: 10, url: 'https://cdn/x' }), false);
  assert.equal(isImageUpload({ contentType: 'image/png', size: 99e6, url: 'https://cdn/x.png' }), false);
});

test('embed command: staff + Manage Server gate', () => {
  const cmd = COMMANDS.find(c => c.name === 'embed');
  assert.ok(cmd);
  assert.deepEqual(cmd.options[0].choices.map(c => c.value),
    ['welcome', 'leave', 'greet']);
  assert.equal(COMMAND_ACCESS.embed.permission, PERM.ManageGuild);
  const member = (bits) => ({ id: 'u', permissions: { has: b => bits.includes(String(b)) } });
  const gates = { isOwner: () => false, isStaff: m => m.staff, hasAdminRole: () => false };
  const staffNoPerm = { ...member([]), staff: true };
  const staffPerm = { ...member([PERM.ManageGuild]), staff: true };
  const permOnly = member([PERM.ManageGuild]);
  assert.equal(canUseCommand('embed', staffNoPerm, gates), false);
  assert.equal(canUseCommand('embed', staffPerm, gates), true);
  assert.equal(canUseCommand('embed', permOnly, gates), false);
});
