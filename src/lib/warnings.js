// Warning history helpers. Records live in db.warnings[userId] as
// {by, reason, at}; `at` is internal ordering only and is never shown.
// Bounded per user so the store cannot grow without limit.
export const WARNING_CAP = 50;
export const WARNING_SHOW_MAX = 15;

export function addWarning(db, userId, record, cap = WARNING_CAP) {
  db.warnings ??= {};
  const list = db.warnings[userId] ??= [];
  list.push({
    by: String(record?.by || ''),
    reason: String(record?.reason || 'no reason given').slice(0, 500),
    at: Number(record?.at) || Date.now(),
  });
  if (list.length > cap) list.splice(0, list.length - cap); // keep newest
  return list.length;
}

export function warningList(db, userId) {
  const list = db?.warnings?.[userId];
  return Array.isArray(list) ? list : [];
}

// Newest last (chronological), capped for one embed. Returns the slice to
// show plus how many older records were left out.
export function warningsToShow(db, userId, max = WARNING_SHOW_MAX) {
  const list = warningList(db, userId);
  const shown = list.slice(-max);
  return { total: list.length, shown, hidden: list.length - shown.length };
}

export function clearWarnings(db, userId) {
  const count = warningList(db, userId).length;
  if (db?.warnings) delete db.warnings[userId];
  return count;
}
