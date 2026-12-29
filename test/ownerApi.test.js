import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keyOk, payloadsFrom } from '../src/lib/ownerApi.js';

test('owner api auth', () => {
  assert.ok(keyOk('Bearer abc123', 'abc123'));
  assert.ok(!keyOk('Bearer abc124', 'abc123'));
  assert.ok(!keyOk('abc123', 'abc123'));
  assert.ok(!keyOk(undefined, 'abc123'));
  assert.ok(!keyOk('Bearer abc123', ''));
});

test('owner api payloads', () => {
  const p = payloadsFrom({ contents: ['ye done', '@everyone test'] });
  assert.equal(p.length, 2);
  assert.deepEqual(p[1].allowedMentions, { parse: [] }); // mass ping impossible
  const e = payloadsFrom({ embed: { title: 'report', description: 'sab done' } });
  assert.equal(e.length, 1);
  assert.throws(() => payloadsFrom({}));
  assert.throws(() => payloadsFrom({ content: '   ' }));
  assert.throws(() => payloadsFrom({ embed: {} }));
});

test('owner api rich embed banner buttons same message', () => {
  const p = payloadsFrom({
    content: 'welcome',
    banner: true,
    embed: { title: 'Welcome to Desire', description: 'first quest' },
    buttons: [{ label: 'Start quest', url: 'https://discord.com/channels/1/2' }],
  });
  assert.equal(p.length, 1); // ek hi message, repeat ni
  assert.equal(p[0].content, 'welcome');
  assert.equal(p[0].embeds.length, 1);
  assert.equal(p[0].files.length, 1);
  assert.equal(p[0].components.length, 1);
  assert.throws(() => payloadsFrom({ buttons: [{ label: 'x', url: 'http://bad' }] }));
});
