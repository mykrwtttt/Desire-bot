import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

// Guard (da, 2026-12-31): a stale local copy once overwrote main
// and brought back every module the cleanup deleted, plus boot
// code that recreated roles/channels. This test fails if any of
// that returns, so a bad push is caught before it ships.
const DELETED = [
  'src/modules/templateReply.js',
  'src/modules/translate.js',
  'src/modules/levels.js',
  'src/modules/social.js',
  'src/modules/embedBuilder.js',
  'src/modules/logs.js',
  'src/lib/announce.js',
  'src/lib/embedBuilder.js',
  'src/lib/translate.js',
  'game.js',
];
const DELETED_MODULES = ['templateReply', 'translate', 'levels', 'social'];

test('guard: deleted modules stay deleted', () => {
  for (const f of DELETED)
    assert.equal(existsSync(new URL(`../${f}`, import.meta.url)), false,
      `${f} was deleted in the cleanup and must not return`);
});

test('guard: bootsetup never creates roles or channels', () => {
  const boot = readFileSync(
    new URL('../src/modules/bootsetup.js', import.meta.url), 'utf8');
  assert.doesNotMatch(boot, /roles\.create/);
  assert.doesNotMatch(boot, /channels\.create/);
});

test('guard: module registry lists no deleted module', () => {
  const idx = readFileSync(
    new URL('../src/modules/index.js', import.meta.url), 'utf8');
  for (const name of DELETED_MODULES) {
    assert.doesNotMatch(idx, new RegExp(`from '\\./${name}\\.js'`), name);
    assert.doesNotMatch(idx, new RegExp(`\\b${name}\\b`), name);
  }
});
