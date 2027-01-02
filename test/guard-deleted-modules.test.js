import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

// Guard (da, 2026-12-31): a stale local copy once overwrote main
// and brought back every module the cleanup deleted, plus boot
// code that recreated roles/channels. This test fails if any of
// that returns, so a bad push is caught before it ships.
// Guard (da, 2027-01-02): the quest system and every streak DM
// alert were deleted completely. They must not return either.
const DELETED = [
  'src/modules/templateReply.js',
  'src/modules/translate.js',
  'src/modules/levels.js',
  'src/modules/social.js',
  'src/modules/embedBuilder.js',
  'src/modules/logs.js',
  'src/modules/game.js',
  'src/lib/announce.js',
  'src/lib/embedBuilder.js',
  'src/lib/translate.js',
  'src/lib/game.js',
  'src/lib/questBank.js',
  'src/lib/proofPhoto.js',
  'game.js',
];
const DELETED_MODULES = ['templateReply', 'translate', 'levels', 'social', 'game'];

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

// Every src file except the base64 artwork bundles (cardAssets*:
// retired panel/banner art stays unrendered there, exactly like
// the 2026-12-31 cleanup left it).
function srcFiles() {
  const out = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const url = new URL(e.name + (e.isDirectory() ? '/' : ''), dir);
      if (e.isDirectory()) walk(url);
      else if (e.name.endsWith('.js') && !e.name.startsWith('cardAssets'))
        out.push(url);
    }
  };
  walk(new URL('../src/', import.meta.url));
  return out;
}

test('guard: no quest system anywhere in src', () => {
  const banned = [
    /\bquest\b/i, /quest-change/i, /questCardPng/, /QUEST_PANEL/,
    /questBank/, /completeQuest/, /ensureQuests/, /applyPenalty/,
    /lockedGoals/, /lockGoals/, /photoQueue/, /photo-verdict/,
    /finishPhotoVerdict/, /BREW_PHOTO_CHECK/,
  ];
  for (const f of srcFiles()) {
    const src = readFileSync(f, 'utf8');
    for (const re of banned)
      assert.doesNotMatch(src, re, `${f.pathname} matches ${re}`);
  }
});

test('guard: no streak DM alerts anywhere in src', () => {
  const banned = [
    /streakRescueDm/, /STREAK_RESCUE_DM/, /STREAK_RESCUE_\d/,
    /STILL ALIVE/, /GETTING COLD/, /LAST CHANCE/,
    /streak is being held/, /getting cold/i, /last chance/i,
  ];
  for (const f of srcFiles()) {
    const src = readFileSync(f, 'utf8');
    for (const re of banned)
      assert.doesNotMatch(src, re, `${f.pathname} matches ${re}`);
  }
  // The streak module itself must never DM anyone: no register
  // tick, no member/author send. Welcome/leave DMs live in the
  // welcome module and are not streak alerts.
  const streak = readFileSync(
    new URL('../src/modules/streak.js', import.meta.url), 'utf8');
  assert.doesNotMatch(streak, /\.send\(/);
  assert.doesNotMatch(streak, /setInterval/);
});
