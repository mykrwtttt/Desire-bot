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

export function createLogger({
  stream = process.stdout, errorStream = process.stderr,
  env = process.env, now = () => new Date(),
} = {}) {
  const colorFor = (target) =>
    !!target?.isTTY && !env.NO_COLOR && env.TERM !== 'dumb';
  const write = (level, section, message, details) => {
    const target = level === 'error' || level === 'warn' ? errorStream : stream;
    target.write(formatLog(level, section, message, details,
      { color: colorFor(target), now: now() }) + '\n');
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
    banner() { stream.write(formatBanner({ color: colorFor(stream) }) + '\n'); },
    section(name) {
      stream.write(formatLog('info', name, '─'.repeat(28),
        [], { color: colorFor(stream), now: now() }) + '\n');
    },
  };
}

export const logger = createLogger();
