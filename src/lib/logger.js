// Structured colored console logger.
// HostMyBot/bootstrap.log is not a TTY, so colors turn themselves off
// there and the plain text stays readable. NO_COLOR is respected.
const COLORS = {
  reset: '\x1b[0m', grey: '\x1b[90m', cyan: '\x1b[36m',
  green: '\x1b[32m', yellow: '\x1b[33m', red: '\x1b[31m',
  magenta: '\x1b[35m', bold: '\x1b[1m',
};
const LEVELS = {
  info: { symbol: '•', color: 'cyan' },
  success: { symbol: '✓', color: 'green' },
  warn: { symbol: '⚠', color: 'yellow' },
  error: { symbol: '✗', color: 'red' },
  debug: { symbol: '•', color: 'grey' },
};
const IST_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', hour12: false,
  hour: '2-digit', minute: '2-digit', second: '2-digit',
});

export function redactSecrets(value) {
  return String(value ?? '')
    .replace(/\b(DISCORD_TOKEN|TOKEN|SECRET|PASSWORD|API[_-]?KEY)\s*=\s*\S+/gi, '$1=[redacted]')
    .replace(/\bBearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/\b[\w-]{24,}\.[\w-]{6,}\.[\w-]{27,}\b/g, '[redacted]')
    .replace(/\bmfa\.[\w-]{20,}\b/g, '[redacted]');
}

const detailText = (detail, level) => {
  if (detail instanceof Error)
    return level === 'error' && detail.stack
      ? detail.stack : detail.message;
  if (Array.isArray(detail))
    return detail.length ? detail.join(' · ') : '';
  if (detail && typeof detail === 'object') {
    try { return JSON.stringify(detail); } catch { return String(detail); }
  }
  return String(detail ?? '');
};

export function formatLog(level, section, message, details = [], {
  color = false, now = new Date(),
} = {}) {
  const meta = LEVELS[level] || LEVELS.info;
  const paint = (text, name) =>
    color ? `${COLORS[name]}${text}${COLORS.reset}` : text;
  const time = paint(`[${IST_TIME.format(now)} IST]`, 'grey');
  const symbol = paint(meta.symbol, meta.color);
  const label = paint(String(section || 'bot').toUpperCase().padEnd(10), 'magenta');
  const body = redactSecrets(message);
  const extra = details.map(d => detailText(d, level)).filter(Boolean)
    .map(redactSecrets);
  const lines = [`${time} ${symbol} ${label} ${body}`];
  for (const item of extra)
    for (const line of item.split('\n'))
      if (line.trim()) lines.push(`             ${paint('│', 'grey')} ${line}`);
  return lines.join('\n');
}

export function formatBanner({ color = false } = {}) {
  const paint = (text, name) =>
    color ? `${COLORS[name]}${text}${COLORS.reset}` : text;
  return [
    paint('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'magenta'),
    `${paint('✦', 'cyan')} ${paint('DESIRE', 'bold')} ${paint('· self improvement bot', 'grey')}`,
    paint('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'magenta'),
  ].join('\n');
}

// Clean startup panel (da, 2026-12-31): startup itself keeps the
// raw logs above exactly as they are, so a problem stays visible
// and fixable. Only when every startup step passed with no error
// is the console cleared and this plain-English panel shown;
// after that, runtime logs stay plain sentences (see formatCleanLog).
export const STARTUP_FAILURE_LINE =
  'Bot could not start fully. The logs above show the problem.';
export const CLEAR_CONSOLE = '\x1b[2J\x1b[3J\x1b[H';

export function formatStartupPanel({ photoCheck = false, savedData = false } = {}) {
  const line = '─'.repeat(22);
  return [
    'Desire bot has started',
    line,
    '✓ Bot is online',
    '✓ Commands are ready',
    '✓ Server check passed',
    // Cached/skipped boot steps count as passed; say so plainly.
    ...(savedData ? ['✓ Saved data loaded. Only new changes were checked.'] : []),
    ...(photoCheck ? ['✓ Photo check is ready'] : []),
    line,
    'Process started',
    'Process completed',
  ].join('\n');
}

// Plain-English runtime line once the clean panel is up: no time,
// no section label, no technical tags. Errors keep their original
// detail under a plain heading so nothing needed to fix them is lost.
export function formatCleanLog(level, section, message, details = []) {
  const body = redactSecrets(message);
  const extra = details.map(d => detailText(d, level)).filter(Boolean)
    .map(redactSecrets);
  if (level === 'error')
    return ['Something went wrong:', body, ...extra].join('\n');
  return [body, ...extra].join('\n');
}

// Every step that must pass before the console may be cleared.
export const STARTUP_STEPS = ['online', 'commands', 'health', 'setup', 'ownerApi'];

export function createLogger({
  stream = process.stdout, errorStream = process.stderr,
  env = process.env, now = () => new Date(),
  photoCheckEnabled = env.BREW_PHOTO_CHECK === '1',
} = {}) {
  const colorFor = (target) =>
    !!target?.isTTY && !env.NO_COLOR && env.TERM !== 'dumb';
  // Startup outcome tracking: a step marked failed (or any error
  // logged before the decision) can never be un-failed, and the
  // decision is made once, when every step has reported.
  const steps = new Map();
  let startupError = false;
  let decided = false;
  let clean = false;
  let savedData = false;
  const decide = (forceFail = false) => {
    if (decided) return;
    if (!forceFail && !STARTUP_STEPS.every(s => steps.has(s))) return;
    decided = true;
    const allOk = !forceFail && !startupError &&
      STARTUP_STEPS.every(s => steps.get(s) === true);
    if (allOk) {
      clean = true;
      stream.write(CLEAR_CONSOLE +
        formatStartupPanel({ photoCheck: photoCheckEnabled, savedData }) + '\n');
    } else {
      errorStream.write(STARTUP_FAILURE_LINE + '\n');
    }
  };
  const write = (level, section, message, details) => {
    if (level === 'error' && !decided) startupError = true;
    const target = level === 'error' || level === 'warn' ? errorStream : stream;
    target.write((clean
      ? formatCleanLog(level, section, message, details)
      : formatLog(level, section, message, details,
        { color: colorFor(target), now: now() })) + '\n');
  };
  return {
    info: (section, message, ...details) => write('info', section, message, details),
    success: (section, message, ...details) => write('success', section, message, details),
    warn: (section, message, ...details) => write('warn', section, message, details),
    error: (section, message, ...details) => write('error', section, message, details),
    debug: (section, message, ...details) => {
      if (env.DEBUG || env.LOG_LEVEL === 'debug')
        write('debug', section, message, details);
    },
    // Report one startup step's outcome; the panel/clear decision
    // fires when the last step reports (see decide above).
    startupStep(name, ok) {
      if (decided || !STARTUP_STEPS.includes(name)) return;
      if (steps.get(name) !== false) steps.set(name, !!ok);
      decide();
    },
    // A boot step used saved data instead of re-checking: the
    // clean panel says so. Never affects pass/fail by itself.
    savedDataUsed() { savedData = true; },
    // Startup is over and it failed (login refused, another copy
    // already running, no token): keep the raw logs, say so plainly.
    startupFailed() { decide(true); },
    banner() { stream.write(formatBanner({ color: colorFor(stream) }) + '\n'); },
    section(name) {
      stream.write(formatLog('info', name, '─'.repeat(28),
        [], { color: colorFor(stream), now: now() }) + '\n');
    },
  };
}

export const logger = createLogger();
