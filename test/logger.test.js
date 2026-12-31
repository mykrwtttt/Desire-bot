// Clean startup logs (da, 2026-12-31): raw logs during startup,
// clear + plain panel only when every startup step passed, raw
// logs kept with a plain failure line when anything went wrong.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createLogger, formatStartupPanel, STARTUP_FAILURE_LINE, CLEAR_CONSOLE,
} from '../src/lib/logger.js';

function harness(opts = {}) {
  const out = [], err = [];
  const logger = createLogger({
    stream: { write: (s) => out.push(s) },
    errorStream: { write: (s) => err.push(s) },
    env: {},
    ...opts,
  });
  return { logger, out: () => out.join(''), err: () => err.join('') };
}
const passAll = (logger, except = null) => {
  for (const step of ['online', 'commands', 'health', 'setup', 'ownerApi'])
    logger.startupStep(step, step !== except);
};

test('panel text is exact, photo line only when enabled', () => {
  assert.equal(formatStartupPanel({ photoCheck: true }), [
    'Desire bot has started',
    '─'.repeat(22),
    '✓ Bot is online',
    '✓ Commands are ready',
    '✓ Server check passed',
    '✓ Photo check is ready',
    '─'.repeat(22),
    'Process started',
    'Process completed',
  ].join('\n'));
  assert.ok(!formatStartupPanel().includes('Photo check'));
});

test('all steps pass: console clears, panel shows, runtime logs are plain', () => {
  const { logger, out, err } = harness({ photoCheckEnabled: true });
  logger.info('bot', 'starting up raw line');
  passAll(logger);
  assert.ok(out().startsWith('['), 'raw startup log kept before the clear');
  assert.ok(out().includes(CLEAR_CONSOLE + formatStartupPanel({ photoCheck: true })));
  assert.equal(err(), '');
  logger.info('photo-check', 'Photo check started for someone.');
  assert.ok(out().endsWith('Photo check started for someone.\n'));
  logger.error('bot', 'A message could not be handled.', 'boom detail');
  assert.equal(err(), 'Something went wrong:\nA message could not be handled.\nboom detail\n');
});

test('any failed step: no clear, raw logs kept, plain failure line', () => {
  for (const bad of ['online', 'commands', 'health', 'setup', 'ownerApi']) {
    const { logger, out, err } = harness();
    logger.error('health', 'raw problem detail');
    passAll(logger, bad);
    assert.ok(!out().includes(CLEAR_CONSOLE), bad);
    assert.ok(!out().includes('Desire bot has started'), bad);
    assert.ok(err().includes('raw problem detail'), bad);
    assert.ok(err().endsWith(STARTUP_FAILURE_LINE + '\n'), bad);
    // Runtime logs stay in the raw format so the problem stays visible.
    logger.info('photo-check', 'Photo check started for someone.');
    assert.match(out(), /PHOTO-CHECK.*Photo check started/);
  }
});

test('an error during startup blocks the clear even if steps pass', () => {
  const { logger, out, err } = harness();
  logger.error('setup', 'missing role(s), not created: @rank E');
  passAll(logger);
  assert.ok(!out().includes(CLEAR_CONSOLE));
  assert.ok(err().endsWith(STARTUP_FAILURE_LINE + '\n'));
});

test('a failed step cannot be un-failed by a later retry', () => {
  const { logger, out } = harness();
  logger.startupStep('commands', false);
  passAll(logger); // commands reports true again on retry
  assert.ok(!out().includes(CLEAR_CONSOLE));
});

test('startupFailed keeps raw logs and prints the failure line once', () => {
  const { logger, out, err } = harness();
  logger.error('bot', 'login failed', 'bad token detail');
  logger.startupFailed();
  logger.startupFailed();
  passAll(logger);
  assert.ok(!out().includes(CLEAR_CONSOLE));
  assert.equal(err().split(STARTUP_FAILURE_LINE).length - 1, 1);
});

test('no panel before every step has reported', () => {
  const { logger, out, err } = harness();
  for (const step of ['online', 'commands', 'health', 'setup'])
    logger.startupStep(step, true);
  assert.equal(out(), '');
  assert.equal(err(), '');
  logger.startupStep('ownerApi', true);
  assert.ok(out().includes(CLEAR_CONSOLE));
});
