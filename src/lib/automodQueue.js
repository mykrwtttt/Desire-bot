// Fast, spam-resilient automod delete scheduling.
//
// Detection is synchronous in the module; this queue only owns the
// Discord delete calls. A burst never waits on mod-log/notice APIs,
// never gets dropped by a cooldown, and one busy channel cannot block
// deletes in another channel.

const sleepDefault = (ms) => new Promise(resolve => setTimeout(resolve, ms));

export function retryAfterMs(error) {
  const raw = error?.retryAfter ?? error?.retry_after ??
    error?.rawError?.retry_after ?? error?.data?.retry_after ??
    error?.headers?.['retry-after'] ?? error?.headers?.get?.('retry-after');
  const seconds = Number(raw);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : null;
}

export function isAlreadyGone(error) {
  return error?.code === 10008 || error?.rawError?.code === 10008 ||
    (error?.status === 404 && /unknown message/i.test(error?.message || ''));
}

export function isTransientDeleteError(error) {
  if (!error) return false;
  if (error.status === 429 || retryAfterMs(error) !== null) return true;
  if (Number(error.status) >= 500) return true;
  return ['ECONNRESET', 'ECONNABORTED', 'ETIMEDOUT', 'EAI_AGAIN',
    'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET'].includes(error.code);
}

export class DeleteScheduler {
  constructor({
    concurrency = 24,
    perChannel = 8,
    maxAttempts = 6,
    baseDelayMs = 250,
    maxDelayMs = 10_000,
    dedupeTtlMs = 60_000,
    sleep = sleepDefault,
    now = () => Date.now(),
    random = Math.random,
  } = {}) {
    this.concurrency = Math.max(1, concurrency);
    this.perChannel = Math.max(1, perChannel);
    this.maxAttempts = Math.max(1, maxAttempts);
    this.baseDelayMs = baseDelayMs;
    this.maxDelayMs = maxDelayMs;
    this.dedupeTtlMs = dedupeTtlMs;
    this.sleep = sleep;
    this.now = now;
    this.random = random;
    this.pending = [];
    this.active = 0;
    this.activeByChannel = new Map();
    this.jobs = new Map(); // message id -> job (in-flight + short TTL)
    this.metrics = {
      enqueued: 0, deduped: 0, attempts: 0, deleted: 0, gone: 0,
      failed: 0, retries: 0, maxPending: 0,
      detectionCount: 0, detectionTotalMs: 0, detectionMaxMs: 0,
      scheduleCount: 0, scheduleTotalMs: 0, scheduleMaxMs: 0,
    };
  }

  recordDetection(ms) {
    if (!Number.isFinite(ms) || ms < 0) return;
    const m = this.metrics;
    m.detectionCount++;
    m.detectionTotalMs += ms;
    m.detectionMaxMs = Math.max(m.detectionMaxMs, ms);
  }

  prune(now = this.now()) {
    for (const [id, job] of this.jobs)
      if (job.doneAt && now - job.doneAt > this.dedupeTtlMs)
        this.jobs.delete(id);
    // Hard memory bound for completed dedupe entries. In-flight jobs are
    // never dropped: dropping one would mean ignoring spam.
    if (this.jobs.size > 5000) {
      for (const [id, job] of this.jobs) {
        if (this.jobs.size <= 5000) break;
        if (job.doneAt) this.jobs.delete(id);
      }
    }
  }

  enqueue({ id, channelId = '', delete: deleteFn, onDone } = {}) {
    const started = performance.now();
    this.prune();
    const existing = id ? this.jobs.get(id) : null;
    // Dedupe in-flight and successful deletes. A permanently failed
    // delete may be re-queued by a later edit/event, never ignored.
    if (existing && (!existing.doneAt || existing.result?.ok)) {
      this.metrics.deduped++;
      return existing.promise;
    }
    let resolve;
    const promise = new Promise(r => { resolve = r; });
    const job = {
      id: id || `job-${this.metrics.enqueued}`,
      channelId: channelId || 'unknown',
      deleteFn, onDone, resolve, promise,
      attempts: 0, doneAt: 0, result: null, enqueuedAt: this.now(),
    };
    if (id) this.jobs.set(id, job);
    this.pending.push(job);
    this.metrics.enqueued++;
    this.metrics.maxPending = Math.max(this.metrics.maxPending, this.pending.length);
    const scheduleMs = performance.now() - started;
    this.metrics.scheduleCount++;
    this.metrics.scheduleTotalMs += scheduleMs;
    this.metrics.scheduleMaxMs = Math.max(this.metrics.scheduleMaxMs, scheduleMs);
    this.pump();
    return promise;
  }

  pump() {
    while (this.active < this.concurrency && this.pending.length) {
      const index = this.pending.findIndex(job =>
        (this.activeByChannel.get(job.channelId) || 0) < this.perChannel);
      if (index === -1) return; // every pending channel is at its cap
      const [job] = this.pending.splice(index, 1);
      this.active++;
      this.activeByChannel.set(job.channelId,
        (this.activeByChannel.get(job.channelId) || 0) + 1);
      // Intentionally not awaited by callers: deletes run in parallel.
      this.run(job).finally(() => {
        this.active--;
        const left = (this.activeByChannel.get(job.channelId) || 1) - 1;
        if (left > 0) this.activeByChannel.set(job.channelId, left);
        else this.activeByChannel.delete(job.channelId);
        this.pump();
      });
    }
  }

  async run(job) {
    let result;
    for (;;) {
      job.attempts++;
      this.metrics.attempts++;
      try {
        await job.deleteFn();
        this.metrics.deleted++;
        result = { ok: true, gone: false, attempts: job.attempts };
        break;
      } catch (error) {
        if (isAlreadyGone(error)) {
          this.metrics.gone++;
          result = { ok: true, gone: true, attempts: job.attempts };
          break;
        }
        if (!isTransientDeleteError(error) || job.attempts >= this.maxAttempts) {
          this.metrics.failed++;
          result = { ok: false, error, attempts: job.attempts };
          break;
        }
        this.metrics.retries++;
        const hinted = retryAfterMs(error);
        const backoff = Math.min(this.maxDelayMs,
          this.baseDelayMs * 2 ** (job.attempts - 1));
        const delay = hinted !== null
          ? Math.max(hinted, 50)
          : backoff + Math.floor(this.random() * 100);
        await this.sleep(delay);
      }
    }
    job.doneAt = this.now();
    job.result = result;
    try { job.onDone?.(result); } catch {}
    job.resolve(result);
    return result;
  }

  stats() {
    const m = this.metrics;
    return {
      ...m,
      pending: this.pending.length,
      active: this.active,
      tracked: this.jobs.size,
      avgDetectionMs: m.detectionCount
        ? m.detectionTotalMs / m.detectionCount : 0,
      avgScheduleMs: m.scheduleCount
        ? m.scheduleTotalMs / m.scheduleCount : 0,
    };
  }

  reset() {
    this.pending.length = 0;
    this.jobs.clear();
    this.activeByChannel.clear();
    for (const key of Object.keys(this.metrics)) this.metrics[key] = 0;
  }
}

// Mod-log batching: deletes happen first; log entries collect for a
// short window (or until a burst fills a batch) and go out grouped.
// A slow/failing log channel can never delay or drop a delete.
export class AutomodLogBatcher {
  constructor({ send, windowMs = 1200, maxBatch = 25 } = {}) {
    this.send = send;
    this.windowMs = windowMs;
    this.maxBatch = Math.max(1, maxBatch);
    this.entries = [];
    this.timer = null;
    this.flushQueued = false;
    this.metrics = { added: 0, flushes: 0, sent: 0, failed: 0, grouped: 0 };
  }

  add(entry) {
    this.entries.push(entry);
    this.metrics.added++;
    if (this.entries.length >= this.maxBatch) {
      // Coalesce a same-tick burst into one flush instead of slicing
      // it into partial batches while adds are still arriving.
      if (!this.flushQueued) {
        this.flushQueued = true;
        queueMicrotask(() => { this.flushQueued = false; void this.flush(); });
      }
      return;
    }
    if (!this.timer) {
      this.timer = setTimeout(() => { void this.flush(); }, this.windowMs);
      this.timer.unref?.();
    }
  }

  async flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (!this.entries.length) return [];
    const batch = this.entries.splice(0, this.entries.length);
    this.metrics.flushes++;
    const groups = new Map();
    for (const entry of batch) {
      const key = [entry.guildId, entry.channelId, entry.reasons.join(','),
        entry.edited ? 'edit' : 'new'].join('|');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(entry);
    }
    const results = [];
    for (const group of groups.values()) {
      if (group.length > 1) this.metrics.grouped += group.length;
      try {
        await this.send(group);
        this.metrics.sent++;
        results.push({ ok: true, count: group.length });
      } catch {
        this.metrics.failed++;
        results.push({ ok: false, count: group.length });
      }
    }
    return results;
  }

  reset() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.entries.length = 0;
    for (const key of Object.keys(this.metrics)) this.metrics[key] = 0;
  }
}

export function formatAutomodLogGroup(group) {
  const first = group[0];
  if (group.length === 1) {
    return `» **Member:** ${first.memberTag}\n\n` +
      `» **Channel:** <#${first.channelId}>${first.edited ? ' (edited message)' : ''}\n\n` +
      `» **Reason:** ${first.reasons.join(', ')}\n\n` +
      `» **Deleted:** ${(first.content || '').slice(0, 300)}`;
  }
  const members = [...new Set(group.map(e => e.memberTag))];
  const shown = members.slice(0, 10).join(', ') +
    (members.length > 10 ? ` and ${members.length - 10} more` : '');
  const samples = group.slice(0, 3)
    .map(e => `» ${(e.content || '').slice(0, 120)}`).join('\n\n');
  return `» **Messages deleted:** ${group.length}\n\n` +
    `» **Members:** ${shown}\n\n` +
    `» **Channel:** <#${first.channelId}>${first.edited ? ' (edited messages)' : ''}\n\n` +
    `» **Reason:** ${first.reasons.join(', ')}\n\n` +
    `» **Samples:**\n\n${samples}`;
}
