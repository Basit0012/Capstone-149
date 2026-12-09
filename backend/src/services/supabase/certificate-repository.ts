import type { SupabaseClient } from '@supabase/supabase-js';
import type { CertificateListQuery, CertificateRepository, CertificateRow, IssueInput } from '../../deps.js';
import { todayInAppZone } from '../../domain/certificate.js';
import { fromDatabaseError, type PostgrestLikeError } from '../../lib/errors.js';
import type { Page, PublicCertificateRecord, RequestViewer } from '../../types/domain.js';
import type { UserClientFactory } from './client.js';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function check(error: PostgrestLikeError | null): void {
  if (error) throw fromDatabaseError(error);
}
const one = (v: unknown): Row | null => (Array.isArray(v) ? ((v[0] as Row) ?? null) : ((v as Row) ?? null));
const likePattern = (text: string) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

const SELECT = `
  id, certificate_number, status, issue_date, expiry_date, application_id, instrument_id, owner_id,
  signature, key_id, pdf_path, instrument_snapshot, revoked_at, revoked_reason, created_at,
  owner:profiles!certificates_owner_id_fkey(id, full_name, organization),
  issuer:profiles!certificates_issued_by_fkey(id, full_name),
  superseded:certificates!certificates_superseded_by_fkey(id, certificate_number),
  application:applications(jurisdiction:jurisdictions(id, code, name))`;

function toRow(r: Row): CertificateRow {
  const snap = (r.instrument_snapshot ?? {}) as Row;
  const owner = one(r.owner);
  const issuer = one(r.issuer);
  const sup = one(r.superseded);
  const jur = one(one(r.application)?.jurisdiction);
  return {
    id: r.id,
    certificateNumber: r.certificate_number,
    storedStatus: r.status,
    issueDate: r.issue_date,
    expiryDate: r.expiry_date,
    applicationId: r.application_id,
    instrumentId: r.instrument_id,
    ownerId: r.owner_id,
    instrument: {
      instrumentType: snap.instrument_type ?? '',
      manufacturer: snap.manufacturer ?? '',
      model: snap.model ?? '',
      serialNumber: snap.serial_number ?? '',
      capacity: snap.capacity ?? '',
      accuracyClass: snap.accuracy_class ?? '',
      location: snap.location ?? '',
      inspectionDate: snap.inspection_date ?? null,
    },
    owner: owner ? { id: owner.id, fullName: owner.full_name, organization: owner.organization ?? '' } : null,
    issuedBy: issuer ? { id: issuer.id, fullName: issuer.full_name } : null,
    jurisdiction: jur ? { id: jur.id, code: jur.code, name: jur.name } : null,
    keyId: r.key_id,
    signature: r.signature,
    pdfPath: r.pdf_path,
    revokedAt: r.revoked_at,
    revokedReason: r.revoked_reason,
    supersededBy: sup ? { id: sup.id, certificateNumber: sup.certificate_number } : null,
    createdAt: r.created_at,
  };
}

export class SupabaseCertificateRepository implements CertificateRepository {
  constructor(
    private readonly service: SupabaseClient,
    private readonly asUser: UserClientFactory
  ) {}

  async list(viewer: RequestViewer, q: CertificateListQuery): Promise<Page<CertificateRow>> {
    const from = (q.page - 1) * q.pageSize;
    let query = this.asUser(viewer.accessToken).from('certificates').select(SELECT, { count: 'exact' });
    if (viewer.role === 'merchant') query = query.eq('owner_id', viewer.userId);
    if (q.statuses?.length) query = query.in('status', q.statuses);
    if (q.search) query = query.ilike('certificate_number', likePattern(q.search));
    if (q.expiringWithinDays !== undefined) {
      const limit = new Date(Date.parse(`${todayInAppZone()}T00:00:00Z`) + q.expiringWithinDays * 86_400_000);
      query = query.in('status', ['VALID', 'EXPIRING_SOON']).lte('expiry_date', limit.toISOString().slice(0, 10));
    }
    const { data, error, count } = await query
      .order(q.expiringWithinDays !== undefined ? 'expiry_date' : 'created_at', {
        ascending: q.expiringWithinDays !== undefined,
      })
      .range(from, from + q.pageSize - 1);
    check(error);
    return { data: ((data ?? []) as Row[]).map(toRow), page: { page: q.page, pageSize: q.pageSize, total: count ?? 0 } };
  }

  async getById(viewer: RequestViewer, id: string): Promise<CertificateRow | null> {
    const { data, error } = await this.asUser(viewer.accessToken).from('certificates').select(SELECT).eq('id', id).maybeSingle();
    check(error);
    return data ? toRow(data as Row) : null;
  }

  async documentSource(id: string): Promise<CertificateRow | null> {
    const { data, error } = await this.service.from('certificates').select(SELECT).eq('id', id).maybeSingle();
    check(error);
    return data ? toRow(data as Row) : null;
  }

  async reserveNumber(): Promise<string> {
    const { data, error } = await this.service.rpc('mv_reserve_certificate_number');
    check(error);
    return data as string;
  }

  async issue(actorId: string, applicationId: string, i: IssueInput): Promise<string> {
    const { data, error } = await this.service.rpc('mv_issue_certificate', {
      p_actor_id: actorId,
      p_application_id: applicationId,
      p_certificate_number: i.certificateNumber,
      p_issue_date: i.issueDate,
      p_expiry_date: i.expiryDate,
      p_signature: i.signature,
      p_key_id: i.keyId,
    });
    check(error);
    return (one(data) as Row).id as string;
  }

  async setPdfPath(actorId: string, certificateId: string, path: string): Promise<void> {
    const { error } = await this.service.rpc('mv_set_certificate_pdf_path', {
      p_actor_id: actorId,
      p_certificate_id: certificateId,
      p_pdf_path: path,
    });
    check(error);
  }

  async revoke(actorId: string, certificateId: string, reason: string): Promise<void> {
    const { error } = await this.service.rpc('mv_revoke_certificate', {
      p_actor_id: actorId,
      p_certificate_id: certificateId,
      p_reason: reason,
    });
    check(error);
  }

  async publicLookup(certificateNumber: string): Promise<PublicCertificateRecord | null> {
    const { data, error } = await this.service.rpc('mv_public_certificate', { p_certificate_number: certificateNumber });
    check(error);
    const r = one(data);
    if (!r) return null;
    return {
      certificateNumber: r.certificate_number,
      status: r.status,
      issueDate: r.issue_date,
      expiryDate: r.expiry_date,
      signedSerialNumber: r.signed_serial_number,
      signature: r.signature,
      keyId: r.key_id,
      instrumentType: r.instrument_type ?? '',
      manufacturer: r.manufacturer ?? '',
      model: r.model ?? '',
      capacity: r.capacity ?? '',
      accuracyClass: r.accuracy_class ?? '',
      location: r.location ?? '',
      businessName: r.business_name,
      jurisdictionName: r.jurisdiction_name,
      revokedOn: r.revoked_on,
      supersededByNumber: r.superseded_by_number,
    };
  }
}
