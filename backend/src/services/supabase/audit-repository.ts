import type { SupabaseClient } from '@supabase/supabase-js';
import type { AuditListQuery, AuditRepository } from '../../deps.js';
import { fromDatabaseError, type PostgrestLikeError } from '../../lib/errors.js';
import type { AuditEntry, Page, RequestViewer } from '../../types/domain.js';
import type { UserClientFactory } from './client.js';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function check(error: PostgrestLikeError | null): void {
  if (error) throw fromDatabaseError(error);
}

const toEntry = (r: Row, actor: Row | null): AuditEntry => ({
  id: Number(r.id),
  action: r.action,
  entityType: r.entity_type,
  entityId: r.entity_id,
  actor: actor?.id ? { id: actor.id, fullName: actor.full_name, role: actor.role } : null,
  before: r.before_state ?? null,
  after: r.after_state ?? null,
  metadata: r.metadata ?? {},
  createdAt: r.created_at,
});

export class SupabaseAuditRepository implements AuditRepository {
  constructor(
    private readonly service: SupabaseClient,
    private readonly asUser: UserClientFactory
  ) {}

  async list(viewer: RequestViewer, q: AuditListQuery): Promise<Page<AuditEntry>> {
    const from = (q.page - 1) * q.pageSize;
    let query = this.asUser(viewer.accessToken)
      .from('audit_logs')
      .select(
        'id, action, entity_type, entity_id, before_state, after_state, metadata, created_at, ' +
          'actor:profiles!audit_logs_actor_id_fkey(id, full_name, role)',
        { count: 'exact' }
      );
    if (q.action) query = q.action.endsWith('.') ? query.like('action', `${q.action}%`) : query.eq('action', q.action);
    if (q.entityType) query = query.eq('entity_type', q.entityType);
    if (q.entityId) query = query.eq('entity_id', q.entityId);
    if (q.actorId) query = query.eq('actor_id', q.actorId);
    if (q.from) query = query.gte('created_at', q.from);
    if (q.to) query = query.lt('created_at', q.to);
    const { data, error, count } = await query
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + q.pageSize - 1);
    check(error);
    const rows = (data ?? []) as unknown as Row[];
    return {
      data: rows.map((r) => toEntry(r, Array.isArray(r.actor) ? r.actor[0] : r.actor)),
      page: { page: q.page, pageSize: q.pageSize, total: count ?? 0 },
    };
  }

  async caseTrail(applicationId: string): Promise<AuditEntry[]> {
    const { data, error } = await this.service.rpc('mv_case_audit', { p_application_id: applicationId });
    check(error);
    return ((data as Row[]) ?? []).map((r) =>
      toEntry(r, r.actor_id ? { id: r.actor_id, full_name: r.actor_name, role: r.actor_role } : null)
    );
  }
}
