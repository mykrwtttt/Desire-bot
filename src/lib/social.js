// Per-user timezones (da, 2027-01-01): quest posting, quest
// and streak days, rescue DMs and every other member-facing
// time follow the member's own timezone. A member sets it
// once with /quest timezone:<choice>; until then IST
// (Asia/Kolkata) is the default, so existing members see no
// change. Discord <t:...> timestamps in text render in each
// viewer's own timezone automatically.
export const DEFAULT_TIMEZONE = 'Asia/Kolkata';
export const TIMEZONE_CHOICES = [
  ['India (IST)', 'Asia/Kolkata'], ['Pakistan (PKT)', 'Asia/Karachi'],
  ['Bangladesh (BST)', 'Asia/Dhaka'], ['Nepal (NPT)', 'Asia/Kathmandu'],
  ['UAE (GST)', 'Asia/Dubai'], ['Singapore (SGT)', 'Asia/Singapore'],
  ['Japan (JST)', 'Asia/Tokyo'], ['Australia Sydney', 'Australia/Sydney'],
  ['UK (London)', 'Europe/London'], ['Germany / France', 'Europe/Berlin'],
  ['Turkey', 'Europe/Istanbul'], ['Russia Moscow', 'Europe/Moscow'],
  ['South Africa', 'Africa/Johannesburg'], ['Nigeria', 'Africa/Lagos'],
  ['Brazil Sao Paulo', 'America/Sao_Paulo'],
  ['US East (New York)', 'America/New_York'],
  ['US Central (Chicago)', 'America/Chicago'],
  ['US Mountain (Denver)', 'America/Denver'],
  ['US West (Los Angeles)', 'America/Los_Angeles'],
  ['Canada Toronto', 'America/Toronto'],
  ['Mexico City', 'America/Mexico_City'],
  ['Indonesia Jakarta', 'Asia/Jakarta'], ['Philippines', 'Asia/Manila'],
  ['Vietnam', 'Asia/Ho_Chi_Minh'], ['UTC', 'UTC'],
];
const TZ_SET = new Set(TIMEZONE_CHOICES.map(([, v]) => v));
export const isKnownTimezone = (tz) => TZ_SET.has(tz);
export const userTimezone = (rec) =>
  (isKnownTimezone(rec?.timezone) ? rec.timezone : DEFAULT_TIMEZONE);
const fmtCache = new Map();
const dateFmt = (tz) => {
  if (!fmtCache.has(tz)) fmtCache.set(tz, new Intl.DateTimeFormat('en-CA',
    { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }));
  return fmtCache.get(tz);
};
export function tzDateString(now = new Date(), tz = DEFAULT_TIMEZONE) {
  return dateFmt(isKnownTimezone(tz) ? tz : DEFAULT_TIMEZONE).format(now);
}
export function tzHour(now = new Date(), tz = DEFAULT_TIMEZONE) {
  return Number(new Intl.DateTimeFormat('en-GB',
    { timeZone: isKnownTimezone(tz) ? tz : DEFAULT_TIMEZONE,
      hour: '2-digit', hour12: false }).format(now)) % 24;
}
export function istDateString(now = new Date()) {
  return tzDateString(now, DEFAULT_TIMEZONE);
}
export const prevDayStr = (dateStr) => {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};
// Midnight grace: proof in the first 2 hours after the
// member's own midnight still counts for their previous day
// when that day is unfinished.
export const GRACE_HOURS = 2;
export function graceDateFor(now = new Date(), tz = DEFAULT_TIMEZONE) {
  return tzHour(now, tz) < GRACE_HOURS
    ? prevDayStr(tzDateString(now, tz)) : null;
}
const dayNumber = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
};
export function nextStreak(last, today, current) {
  if (!last) return { streak: 1, alreadyClaimed: false };
  const diff = dayNumber(today) - dayNumber(last);
  if (diff <= 0) return { streak: current || 1, alreadyClaimed: true };
  if (diff === 1) return { streak: (current || 0) + 1, alreadyClaimed: false };
  return { streak: 1, alreadyClaimed: false };
}
