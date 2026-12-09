import type { SupabaseClient } from '@supabase/supabase-js';
import type { JobRecord, JobRepository, ReminderListQuery, ReminderRepository, ReminderRow } from '../../deps.js';
import { fromDatabaseError, type PostgrestLikeError } from '../../lib/errors.js';
import type { Page, RequestViewer } from '../../types/domain.js';
import type { UserClientFactory } from './client.js';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function check(error: PostgrestLikeError | null): void {
  if (error) throw fromDatabaseError(error);
}
const one = (v: unknown): Row | null => (Array.isArray(v) ? ((v[0] as Row) ?? null) : ((v as Row) ?? null));

export class SupabaseJobRepository implements JobRepository {
  constructor(private readonly service: SupabaseClient) {}

  async runDailyExpiry(): Promise<Record<string, unknown>> {
    const { data, error } = await this.service.rpc('mv_run_daily_expiry');
    check(error);
    return data as Record<string, unknown>;
  }

  async staleUploads(olderThanHours: number, limit: number): Promise<string[]> {
    const { data, error } = await this.service.rpc('mv_stale_upload_intents', {
      p_older_than_hours: olderThanHours,
      p_limit: limit,
    });
    check(error);
    return ((data as Row[]) ?? []).map((r) => r.storage_path as string);
  }

  async finishUploadCleanup(paths: string[], removed: number): Promise<number> {
    const { data, error } = await this.service.rpc('mv_finish_upload_cleanup', { p_paths: paths, p_removed: removed });
    check(error);
    return data as number;
  }

  async status(): Promise<JobRecord[]> {
    const { data, error } = await this.service.rpc('mv_job_status');
    check(error);
    return ((data as Row[]) ?? []).map((r) => ({
      action: r.action,
      lastRunAt: r.last_run_at,
      lastResult: r.last_result,
      runsLast7Days: r.runs_last_7_days ?? 0,
    }));
  }
}

const SELECT = `
  id, reminder_type, due_date, cycle_expiry_date, message, read_at, created_at,
  certificate:certificates(id, certificate_number, status, expiry_date, instrument_id, instrument_snapshot)`;

function toRow(r: Row): ReminderRow {
  const c = one(r.certificate);
  const snap = (c?.instrument_snapshot ?? {}) as Row;
  return {
    id: r.id,
    type: r.reminder_type,
    dueDate: r.due_date,
    cycleExpiryDate: r.cycle_expiry_date,
    message: r.message,
    readAt: r.read_at,
    createdAt: r.created_at,
    certificate: c
      ? {
          id: c.id,
          certificateNumber: c.certificate_number,
          storedStatus: c.status,
          expiryDate: c.expiry_date,
          instrumentId: c.instrument_id,
          instrumentLabel: [snap.manufacturer, snap.model, snap.serial_number && `(${snap.serial_number})`]
            .filter(Boolean)
            .join(' '),
        }
      : null,
  };
}

export class SupabaseReminderRepository implements ReminderRepository {
  constructor(
    private readonly service: SupabaseClient,
    private readonly asUser: UserClientFactory
  ) {}

  async list(viewer: RequestViewer, q: ReminderListQuery): Promise<Page<ReminderRow> & { unreadCount: number }> {
    const db = this.asUser(viewer.accessToken);
    const from = (q.page - 1) * q.pageSize;
    let query = db.from('reminder_logs').select(SELECT, { count: 'exact' });
    if (viewer.role === 'merchant') query = query.eq('owner_id', viewer.userId);
    if (q.unread) query = query.is('read_at', null);
    let unreadQuery = db.from('reminder_logs').select('id', { count: 'exact', head: true }).is('read_at', null);
    if (viewer.role === 'merchant') unreadQuery = unreadQuery.eq('owner_id', viewer.userId);

    const [{ data, error, count }, unread] = await Promise.all([
      query.order('created_at', { ascending: false }).order('id').range(from, from + q.pageSize - 1),
      unreadQuery,
    ]);
    check(error);
    check(unread.error);
    return {
      data: ((data ?? []) as Row[]).map(toRow),
      page: { page: q.page, pageSize: q.pageSize, total: count ?? 0 },
      unreadCount: unread.count ?? 0,
    };
  }

  async markRead(actorId: string, ids: string[] | null): Promise<number> {
    const { data, error } = await this.service.rpc('mv_mark_reminders_read', { p_actor_id: actorId, p_reminder_ids: ids });
    check(error);
    return data as number;
  }
}
