import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EvidenceStorage, JobRecord, JobRepository } from '../src/deps.js';
import { JobRunner } from '../src/jobs/runner.js';
import { isRunOverdue, nextDailyRun } from '../src/jobs/schedule.js';
import { createLogger } from '../src/lib/logger.js';

const logger = createLogger('silent');
const at = (iso: string) => new Date(iso);

describe('daily schedule (IST)', () => {
  it('finds the next 06:00 IST (00:30 UTC)', () => {
    expect(nextDailyRun(at('2026-12-10T00:00:00Z'), '06:00').toISOString()).toBe('2026-12-10T00:30:00.000Z');
    expect(nextDailyRun(at('2026-12-10T00:30:00Z'), '06:00').toISOString()).toBe('2026-12-11T00:30:00.000Z');
    // 01:30 IST on the 11th is still before that day's run
    expect(nextDailyRun(at('2026-12-10T20:00:00Z'), '06:00').toISOString()).toBe('2026-12-11T00:30:00.000Z');
    expect(nextDailyRun(at('2026-12-31T23:00:00Z'), '23:45').toISOString()).toBe('2027-01-01T18:15:00.000Z');
  });

  it('detects a missed run only after today\u2019s scheduled time', () => {
    const now = at('2026-12-10T03:00:00Z'); // 08:30 IST
    expect(isRunOverdue(now, '06:00', null)).toBe(true);
    expect(isRunOverdue(now, '06:00', at('2026-12-10T00:31:00Z'))).toBe(false);
    expect(isRunOverdue(now, '06:00', at('2026-12-09T00:31:00Z'))).toBe(true);
    expect(isRunOverdue(at('2026-12-10T00:10:00Z'), '06:00', at('2026-12-09T00:31:00Z'))).toBe(false);
  });
});

function fakeRepo(overrides: Partial<JobRepository> = {}) {
  const calls: string[] = [];
  const records: JobRecord[] = [];
  const repo: JobRepository = {
    async runDailyExpiry() {
      calls.push('expiry');
      return { reminders_created: 2 };
    },
    async staleUploads() {
      calls.push('stale');
      return ['a/b/c.png'];
    },
    async finishUploadCleanup(paths, removed) {
      calls.push(`finish:${paths.length}:${removed}`);
      return paths.length;
    },
    async status() {
      return records;
    },
    ...overrides,
  };
  return { repo, calls, records };
}

const storage = (ok: boolean): EvidenceStorage => ({
  createUploadUrl: async () => ({ signedUrl: '', token: '', path: '' }),
  inspect: async () => null,
  remove: async () => ok,
  signedDownloadUrls: async () => new Map(),
});

describe('job runner', () => {
  afterEach(() => vi.useRealTimers());

  it('removes abandoned uploads and forgets them', async () => {
    const { repo, calls } = fakeRepo();
    const result = await new JobRunner(repo, storage(true), logger, '06:00').run('upload-cleanup', 'manual');
    expect(result).toEqual({ filesRemoved: 1, intentsCleared: 1, deletionFailed: false });
    expect(calls).toEqual(['stale', 'finish:1:1']);
  });

  it('keeps upload intents for a retry when deletion fails', async () => {
    const { repo, calls } = fakeRepo();
    const result = await new JobRunner(repo, storage(false), logger, '06:00').run('upload-cleanup', 'manual');
    expect(result).toMatchObject({ filesRemoved: 0, deletionFailed: true });
    expect(calls).toEqual(['stale', 'finish:0:0']);
  });

  it('refuses to start the same job twice at once', async () => {
    let release!: () => void;
    const { repo } = fakeRepo({
      runDailyExpiry: () => new Promise((r) => (release = () => r({ ok: true }))),
    });
    const runner = new JobRunner(repo, storage(true), logger, '06:00');
    const first = runner.run('expiry-sweep', 'manual');
    await expect(runner.run('expiry-sweep', 'manual')).rejects.toThrow(/already running/);
    expect((await runner.status()).find((s) => s.name === 'expiry-sweep')?.running).toBe(true);
    release();
    await first;
  });

  it('keeps going when one job fails', async () => {
    const { repo } = fakeRepo({ runDailyExpiry: async () => Promise.reject(new Error('db down')) });
    const out = await new JobRunner(repo, storage(true), logger, '06:00').runAll('schedule');
    expect(out['expiry-sweep']).toEqual({ error: 'db down' });
    expect(out['upload-cleanup']).toMatchObject({ filesRemoved: 1 });
  });

  it('schedules the next run and catches up a missed one on start', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { repo, calls } = fakeRepo();
    const now = () => at('2026-12-10T03:00:00Z');
    const runner = new JobRunner(repo, storage(true), logger, '06:00', now);
    runner.start();
    await vi.waitFor(() => expect(calls).toContain('expiry'));
    expect(calls).toContain('stale');
    const status = await runner.status();
    expect(status[0]!.nextRunAt).toBe('2026-12-11T00:30:00.000Z');
    runner.stop();
    expect((await runner.status())[0]!.nextRunAt).toBeNull();
  });

  it('does not catch up when today\u2019s run already happened', async () => {
    const { repo, calls, records } = fakeRepo();
    records.push(
      { action: 'job.expiry_sweep', lastRunAt: '2026-12-10T00:31:00Z', lastResult: {}, runsLast7Days: 1 },
      { action: 'job.upload_cleanup', lastRunAt: '2026-12-10T00:31:00Z', lastResult: {}, runsLast7Days: 1 }
    );
    const runner = new JobRunner(repo, storage(true), logger, '06:00', () => at('2026-12-10T03:00:00Z'));
    runner.start();
    await new Promise((r) => setTimeout(r, 20));
    runner.stop();
    expect(calls).toEqual([]);
  });
});
