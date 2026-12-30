// Render concurrency cap (audit 128): card renders hold a canvas
// plus PNG buffer each, and avatar/photo fetches hold more. On a
// 512 MB host, many simultaneous card commands could stack those
// buffers and OOM. At most MAX renders build payloads at once;
// the rest wait in line holding nothing but their interaction.
// The queue itself is unbounded on purpose — a queued command is
// slow, a rejected one looks broken — but waiters hold no image
// buffers, so memory stays bounded by MAX.
export function createSemaphore(max = 2) {
  let active = 0;
  const waiters = [];
  const release = () => {
    active--;
    const next = waiters.shift();
    if (next) { active++; next(); }
  };
  return {
    async run(fn) {
      if (active >= max)
        await new Promise(resolve => waiters.push(resolve));
      else active++;
      try { return await fn(); }
      finally { release(); }
    },
    stats: () => ({ active, waiting: waiters.length, max }),
  };
}
const renderSlots = createSemaphore(2);
export const withRenderSlot = (fn) => renderSlots.run(fn);
export const renderStats = () => renderSlots.stats();
