import { test } from 'node:test';
import assert from 'node:assert/strict';
import { missingRoleNames } from '../src/modules/bootsetup.js';
import { ROLES } from '../src/lib/structure.js';

// Regression (2026-12-31): boot reported all 7 rank roles missing
// though they existed — ROLES has 'rank E'..'rank SS' capitalised
// and only the live role name was lowercased before comparing.
test('bootsetup: capitalised rank roles are not reported missing', () => {
  assert.deepEqual(missingRoleNames(ROLES), []);
  assert.deepEqual(missingRoleNames(ROLES.map(n => n.toLowerCase())), []);
  assert.deepEqual(missingRoleNames(ROLES.map(n => n.toUpperCase())), []);
  assert.deepEqual(
    missingRoleNames(ROLES.filter(n => n !== 'rank SS')), ['rank SS']);
});
