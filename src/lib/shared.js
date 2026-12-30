// Shared helpers (one copy only).
export const normalizeKey = (s) => String(s || '').normalize('NFKD')
  .toLowerCase().replace(/[^a-z0-9]/g, '');
export async function fetchAvatar(user) {
  try {
    const url = user?.displayAvatarURL?.({ extension: 'png', size: 256 });
    if (url) {
      const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (res.ok) return Buffer.from(await res.arrayBuffer());
    }
  } catch { /* placeholder on the card */ }
  return null;
}
