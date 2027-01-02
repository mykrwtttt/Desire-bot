// Automod false positives (da, 2026-12-30).
import test from 'node:test';
import assert from 'node:assert/strict';
import { hasLink, checkContent } from '../src/lib/automod.js';

test('automod: normal sentences are not links, obfuscated links are', () => {
  assert.equal(hasLink('done. In the morning I will revise'), false);
  assert.equal(hasLink('class 12 is hard. In physics especially'), false);
  assert.equal(hasLink('join example dot com now'), true);
  assert.equal(hasLink('see youtube.com/@me'), true);
  assert.deepEqual(checkContent('hello everyone, good morning'), []);
});
