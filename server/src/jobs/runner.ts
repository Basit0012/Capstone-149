import type { EvidenceStorage, JobRepository } from '../deps.js';
import { AppError } from '../lib/errors.js';
import type { Logger } from '../lib/logger.js';
import type { JobName, JobStatus } from '../types/domain.js';
import { isRunOverdue, nextDailyRun } from './schedule.js';

type Trigger = 'schedule' | 'startup' | 'manual' | 'cli';

const STALE_UPLOAD_HOURS = 24;
const CLEANUP_BATCH = 500;

const JOBS: Record<JobName, { action: string; description: string }> = {
  'expiry-sweep': {
    action: 'job.expiry_sweep',
    description: 'Marks certificates expiring soon or expired and creates the 30, 15 and 0-day reminders (idempotent).',
  },
  'upload-cleanup': {
    action: 'job.upload_cleanup',
    description: 'Deletes inspection photos uploaded more than 24 hours ago that were never attached to an inspection.',
  },
};

export const JOB_NAMES = Object.keys(JOBS) as JobName[];

/**
 * Runs the scheduled jobs. Each job is single-flight within this process;
 * across processes the database serialises the expiry sweep with an advisory
 * lock, and both jobs are safe to repeat.
 */
export class JobRunner {
  private readonly running = new Set<JobName>();
  private timer: NodeJS.Timeout | null = null;
  private nextRun: Date | null = null;

  constructor(
    private readonly jobs: JobRepository,
    private readonly evidence: EvidenceStorage,
    private readonly logger: Logger,
    private readonly dailyTimeIst: string,
    private readonly now: () => Date = () => new Date()
  ) {}

  async run(name: JobName, trigger: Trigger, actorId?: string): Promise<Record<string, unknown>> {
    if (this.running.has(name)) throw new AppError('CONFLICT', `The ${name} job is already running`);
    this.running.add(name);
    const started = Date.now();
    try {
      const result = name === 'expiry-sweep' ? await this.jobs.runDailyExpiry() : await this.cleanupUploads();
      this.logger.info({ job: name, trigger, actorId, ms: Date.now() - started, result }, 'job finished');
      return result;
    } catch (err) {
      this.logger.error({ job: name, trigger, actorId, err: (err as Error).message }, 'job failed');
      throw err;
    } finally {
      this.running.delete(name);
    }
  }

  async runAll(trigger: Trigger): Promise<Partial<Record<JobName, Record<string, unknown> | { error: string }>>> {
    const out: Partial<Record<JobName, Record<string, unknown> | { error: string }>> = {};
    for (const name of JOB_NAMES) {
      try {
        out[name] = await this.run(name, trigger);
      } catch (err) {
        // One job failing must not stop the others.
        out[name] = { error: (err as Error).message };
      }
    }
    return out;
  }

  async status(): Promise<JobStatus[]> {
    const records = await this.jobs.status();
    return JOB_NAMES.map((name) => {
      const r = records.find((x) => x.action === JOBS[name].action);
      return {
        name,
        description: JOBS[name].description,
        lastRunAt: r?.lastRunAt ?? null,
        lastResult: r?.lastResult ?? null,
        runsLast7Days: r?.runsLast7Days ?? 0,
        nextRunAt: this.nextRun?.toISOString() ?? null,
        running: this.running.has(name),
      };
    });
  }

  /** Starts the daily schedule and catches up if today's run was missed. */
  start(): void {
    this.arm();
    void this.catchUp();
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.nextRun = null;
  }

  private arm(): void {
    const next = nextDailyRun(this.now(), this.dailyTimeIst);
    this.nextRun = next;
    // setTimeout caps at ~24.8 days; a daily schedule is always well below that.
    this.timer = setTimeout(() => {
      void this.runAll('schedule').finally(() => this.arm());
    }, Math.max(next.getTime() - this.now().getTime(), 1_000));
    this.timer.unref();
    this.logger.info({ nextRunAt: next.toISOString() }, 'jobs scheduled');
  }

  private async catchUp(): Promise<void> {
    try {
      const records = await this.jobs.status();
      for (const name of JOB_NAMES) {
        const last = records.find((r) => r.action === JOBS[name].action)?.lastRunAt;
        if (isRunOverdue(this.now(), this.dailyTimeIst, last ? new Date(last) : null)) {
          await this.run(name, 'startup').catch(() => undefined);
        }
      }
    } catch (err) {
      this.logger.warn({ err: (err as Error).message }, 'job catch-up check failed');
    }
  }

  private async cleanupUploads(): Promise<Record<string, unknown>> {
    const paths = await this.jobs.staleUploads(STALE_UPLOAD_HOURS, CLEANUP_BATCH);
    if (paths.length === 0) {
      await this.jobs.finishUploadCleanup([], 0);
      return { filesRemoved: 0, intentsCleared: 0 };
    }
    const removed = await this.evidence.remove(paths);
    // If deletion failed, keep the intents so the next run retries.
    const cleared = await this.jobs.finishUploadCleanup(removed ? paths : [], removed ? paths.length : 0);
    return { filesRemoved: removed ? paths.length : 0, intentsCleared: cleared, deletionFailed: !removed };
  }
}
