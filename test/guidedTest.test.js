import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GUIDED_STEPS, clampStep, nextStep, stepText } from '../src/lib/guidedTest.js';
import { COMMANDS } from '../src/lib/commands.js';
import { COMMAND_ACCESS, canUseCommand } from '../src/lib/access.js';

test('guided test has 10 steps, join first, end last, plain sees/does', () => {
  assert.equal(GUIDED_STEPS.length, 10);
  assert.equal(GUIDED_STEPS[0].id, 'join');
  assert.equal(GUIDED_STEPS.at(-1).id, 'end');
  for (const s of GUIDED_STEPS) {
    assert.ok(s.sees.length > 20 && s.does.length > 10, s.id);
    assert.doesNotMatch(s.sees + s.does, /@everyone|@here/);
  }
  assert.match(stepText(0).title, /Step 1 of 10/);
  assert.match(stepText(9).description, /saved nothing/);
});

test('navigation clamps, restart and stop work', () => {
  assert.equal(nextStep(0, 'back'), 0);
  assert.equal(nextStep(0, 'next'), 1);
  assert.equal(nextStep(9, 'next'), 9);
  assert.equal(nextStep(5, 'restart'), 0);
  assert.equal(nextStep(5, 'stop'), -1);
  assert.equal(clampStep(99), 9);
});

test('/test guided is staff-only in command + access tables', () => {
  const cmd = COMMANDS.find(c => c.name === 'test');
  assert.ok(cmd);
  assert.equal(cmd.options[0].name, 'guided');
  assert.equal(COMMAND_ACCESS.test.tier, 'staff');
  assert.ok(cmd.default_member_permissions);
  const member = { permissions: { has: () => false } };
  assert.equal(canUseCommand('test', member,
    { isOwner: () => false, isStaff: () => false, hasAdminRole: () => false }), false);
  assert.equal(canUseCommand('test', member,
    { isOwner: () => true, isStaff: () => false, hasAdminRole: () => false }), true);
});
