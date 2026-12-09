import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AccessUpdate,
  HealthProbe,
  JurisdictionRepository,
  ProfileListQuery,
  ProfileRepository,
  ProfileSelfUpdate,
  StaffInvite,
  TokenVerifier,
  UserAdminService,
} from '../../deps.js';
import { AppError, fromDatabaseError, type PostgrestLikeError } from '../../lib/errors.js';
import type { Logger } from '../../lib/logger.js';
import type { Jurisdiction, Profile } from '../../types/domain.js';

const PROFILE_COLUMNS =
  'id, email, full_name, phone, organization, role, can_approve, account_status, jurisdiction_id, created_at';

type ProfileRow = {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  organization: string;
  role: Profile['role'];
  can_approve: boolean;
  account_status: Profile['accountStatus'];
  jurisdiction_id: string | null;
  created_at: string;
};

export function toProfile(row: ProfileRow): Profile {
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    phone: row.phone,
    organization: row.organization,
    role: row.role,
    canApprove: row.can_approve,
    accountStatus: row.account_status,
    jurisdictionId: row.jurisdiction_id,
    createdAt: row.created_at,
  };
}

function check(error: PostgrestLikeError | null): void {
  if (error) throw fromDatabaseError(error);
}

/** Escapes % and _ so user search text is treated literally in ILIKE. */
function likePattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

export class SupabaseTokenVerifier implements TokenVerifier {
  constructor(private readonly db: SupabaseClient) {}

  async verify(accessToken: string): Promise<string | null> {
    // auth.getUser validates the JWT with Supabase Auth (signature, expiry,
    // and that the session/user still exists), rather than trusting claims.
    const { data, error } = await this.db.auth.getUser(accessToken);
    if (error || !data.user) return null;
    return data.user.id;
  }
}

export class SupabaseProfileRepository implements ProfileRepository {
  constructor(private readonly db: SupabaseClient) {}

  async getById(id: string): Promise<Profile | null> {
    const { data, error } = await this.db.from('profiles').select(PROFILE_COLUMNS).eq('id', id).maybeSingle();
    check(error);
    return data ? toProfile(data as ProfileRow) : null;
  }

  async list(q: ProfileListQuery) {
    const from = (q.page - 1) * q.pageSize;
    let query = this.db
      .from('profiles')
      .select(PROFILE_COLUMNS, { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(from, from + q.pageSize - 1);
    if (q.role) query = query.eq('role', q.role);
    if (q.jurisdictionId) query = query.eq('jurisdiction_id', q.jurisdictionId);
    if (q.search) {
      const p = likePattern(q.search);
      // PostgREST "or" filter: quote values so commas/parentheses are literal.
      query = query.or(`full_name.ilike."${p}",email.ilike."${p}"`);
    }
    const { data, error, count } = await query;
    check(error);
    return {
      data: (data as ProfileRow[]).map(toProfile),
      page: { page: q.page, pageSize: q.pageSize, total: count ?? 0 },
    };
  }

  async updateSelf(id: string, patch: ProfileSelfUpdate): Promise<Profile> {
    const row: Record<string, unknown> = {};
    if (patch.fullName !== undefined) row.full_name = patch.fullName;
    if (patch.phone !== undefined) row.phone = patch.phone;
    if (patch.organization !== undefined) row.organization = patch.organization;
    const { data, error } = await this.db.from('profiles').update(row).eq('id', id).select(PROFILE_COLUMNS).single();
    check(error);
    return toProfile(data as ProfileRow);
  }

  async updateAccess(actorId: string, userId: string, a: AccessUpdate): Promise<Profile> {
    const { data, error } = await this.db
      .rpc('mv_update_user_access', {
        p_actor_id: actorId,
        p_user_id: userId,
        p_role: a.role,
        p_can_approve: a.canApprove,
        p_jurisdiction_id: a.jurisdictionId,
        p_account_status: a.accountStatus,
      })
      .single();
    check(error);
    return toProfile(data as ProfileRow);
  }
}

export class SupabaseUserAdminService implements UserAdminService {
  constructor(
    private readonly db: SupabaseClient,
    private readonly profiles: ProfileRepository,
    private readonly logger: Logger
  ) {}

  async inviteStaff(actorId: string, invite: StaffInvite): Promise<Profile> {
    const { data, error } = await this.db.auth.admin.inviteUserByEmail(invite.email, {
      data: { full_name: invite.fullName },
      redirectTo: invite.redirectTo,
    });
    if (error || !data.user) {
      if (error && /already|registered|exists/i.test(error.message)) {
        throw new AppError('CONFLICT', 'A user with this email already exists');
      }
      this.logger.error({ err: error?.message }, 'staff invite failed');
      throw new AppError('UPSTREAM_UNAVAILABLE', 'Could not send the invitation. Try again later.');
    }

    const userId = data.user.id;
    try {
      if (invite.organization) {
        await this.profiles.updateSelf(userId, { organization: invite.organization });
      }
      return await this.profiles.updateAccess(actorId, userId, {
        role: invite.role,
        canApprove: invite.canApprove,
        jurisdictionId: invite.jurisdictionId,
        accountStatus: 'active',
      });
    } catch (err) {
      // Compensate: never leave an invited user with a half-granted role.
      const { error: delError } = await this.db.auth.admin.deleteUser(userId);
      if (delError) this.logger.error({ userId, err: delError.message }, 'invite rollback failed');
      throw err;
    }
  }
}

export class SupabaseJurisdictionRepository implements JurisdictionRepository {
  constructor(private readonly db: SupabaseClient) {}

  async listActive(): Promise<Jurisdiction[]> {
    const { data, error } = await this.db
      .from('jurisdictions')
      .select('id, code, name, state_code, district_code')
      .eq('is_active', true)
      .order('name');
    check(error);
    return (data ?? []).map((r) => ({
      id: r.id as string,
      code: r.code as string,
      name: r.name as string,
      stateCode: r.state_code as string,
      districtCode: (r.district_code as string | null) ?? null,
    }));
  }

  async exists(id: string): Promise<boolean> {
    const { count, error } = await this.db
      .from('jurisdictions')
      .select('id', { count: 'exact', head: true })
      .eq('id', id)
      .eq('is_active', true);
    check(error);
    return (count ?? 0) > 0;
  }
}

export class SupabaseHealthProbe implements HealthProbe {
  constructor(private readonly db: SupabaseClient) {}

  async database(): Promise<boolean> {
    const { error } = await this.db.from('jurisdictions').select('id', { head: true, count: 'exact' }).limit(1);
    return !error;
  }
}
