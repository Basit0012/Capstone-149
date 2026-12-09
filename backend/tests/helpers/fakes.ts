import { createApp } from '../../src/app.js';
import { parseConfig } from '../../src/config/env.js';
import type { AccessUpdate, AppDeps, ChatbotFeedbackComment, ChatbotFeedbackRepository, ProfileListQuery, ProfileSelfUpdate, StaffInvite } from '../../src/deps.js';
import { AppError } from '../../src/lib/errors.js';
import { createLogger } from '../../src/lib/logger.js';
import type { Profile } from '../../src/types/domain.js';
import { createWorkflowFakes } from './workflow-fakes.js';

export const JUR = '11111111-1111-4111-8111-111111111111';

export const TEST_ENV = {
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key-not-real',
  SUPABASE_ANON_KEY: 'test-anon-key-not-real-000',
  CLIENT_ORIGINS: 'http://localhost:5173',
  HMAC_ACTIVE_KEY_ID: 'k2',
  HMAC_KEYS_JSON: JSON.stringify({ k1: 'x'.repeat(32), k2: 'y'.repeat(32) }),
};

function profile(id: string, role: Profile['role'], extra: Partial<Profile> = {}): Profile {
  return {
    id,
    email: `${role}-${id.slice(0, 4)}@example.com`,
    fullName: `${role} user`,
    phone: null,
    organization: '',
    role,
    canApprove: false,
    accountStatus: 'active',
    jurisdictionId: role === 'merchant' ? null : JUR,
    createdAt: '2026-12-01T00:00:00Z',
    ...extra,
  };
}

export const USERS = {
  merchant: profile('aaaaaaaa-0000-4000-8000-000000000001', 'merchant'),
  admin: profile('aaaaaaaa-0000-4000-8000-000000000002', 'admin', { canApprove: true }),
  officer: profile('aaaaaaaa-0000-4000-8000-000000000003', 'officer'),
  suspended: profile('aaaaaaaa-0000-4000-8000-000000000004', 'officer', { accountStatus: 'suspended' }),
  merchant2: profile('aaaaaaaa-0000-4000-8000-000000000005', 'merchant'),
  lab: profile('aaaaaaaa-0000-4000-8000-000000000006', 'lab'),
  officerOther: profile('aaaaaaaa-0000-4000-8000-000000000007', 'officer', {
    jurisdictionId: '33333333-3333-4333-8333-333333333333',
  }),
  officer2: profile('aaaaaaaa-0000-4000-8000-000000000008', 'officer'),
  approver: profile('aaaaaaaa-0000-4000-8000-000000000009', 'officer', { canApprove: true, fullName: 'Approver Officer' }),
  approverOther: profile('aaaaaaaa-0000-4000-8000-00000000000a', 'officer', {
    canApprove: true,
    jurisdictionId: '33333333-3333-4333-8333-333333333333',
  }),
  adminNoApproval: profile('aaaaaaaa-0000-4000-8000-00000000000b', 'admin'),
};

/** Token "t-<key>" authenticates as USERS[key]. Anything else is invalid. */
export const tokenFor = (key: keyof typeof USERS) => `t-${key}`;

export type Calls = {
  updateAccess: Array<{ actorId: string; userId: string; access: AccessUpdate }>;
  inviteStaff: Array<{ actorId: string; invite: StaffInvite }>;
  updateSelf: Array<{ id: string; patch: ProfileSelfUpdate }>;
  list: ProfileListQuery[];
};

export function buildTestApp(overrides: Partial<AppDeps> = {}) {
  const store = new Map<string, Profile>(Object.values(USERS).map((p) => [p.id, { ...p }]));
  const calls: Calls = { updateAccess: [], inviteStaff: [], updateSelf: [], list: [] };
  const workflow = createWorkflowFakes(store);
  const feedbackRows: Array<ChatbotFeedbackComment & { userId: string | null }> = [];
  const requireAdmin = (actorId: string) => {
    const p = store.get(actorId);
    if (!p || p.role !== 'admin' || p.accountStatus !== 'active') throw new AppError('FORBIDDEN', 'Not permitted');
  };
  const chatbotFeedback: ChatbotFeedbackRepository = {
    async record(actorId, input) {
      const id = `cccccccc-0000-4000-8000-${String(feedbackRows.length + 1).padStart(12, '0')}`;
      feedbackRows.push({ id, userId: actorId, faqId: input.faqId, category: input.category, feedback: input.feedback, createdAt: new Date().toISOString() });
      return id;
    },
    async summary(actorId) {
      requireAdmin(actorId);
      const by = new Map<string | null, { helpful: number; notHelpful: number; wrong: number; other: number; total: number }>();
      for (const r of feedbackRows) {
        const s = by.get(r.faqId) ?? { helpful: 0, notHelpful: 0, wrong: 0, other: 0, total: 0 };
        if (r.category === 'helpful') s.helpful++;
        else if (r.category === 'not_helpful') s.notHelpful++;
        else if (r.category === 'wrong') s.wrong++;
        else s.other++;
        s.total++;
        by.set(r.faqId, s);
      }
      return [...by].map(([faqId, s]) => ({ faqId, ...s }));
    },
    async recent(actorId, limit) {
      requireAdmin(actorId);
      return feedbackRows.filter((r) => r.feedback).slice(-limit).reverse().map(({ userId: _u, ...r }) => r);
    },
  };

  const deps: AppDeps = {
    config: parseConfig(TEST_ENV),
    logger: createLogger('silent'),
    tokens: {
      async verify(token) {
        const key = token.startsWith('t-') ? (token.slice(2) as keyof typeof USERS) : undefined;
        return key && USERS[key] ? USERS[key].id : null;
      },
    },
    profiles: {
      async getById(id) {
        return store.get(id) ?? null;
      },
      async list(q) {
        calls.list.push(q);
        const all = [...store.values()].filter((p) => !q.role || p.role === q.role);
        return { data: all, page: { page: q.page, pageSize: q.pageSize, total: all.length } };
      },
      async updateSelf(id, patch) {
        calls.updateSelf.push({ id, patch });
        const p = store.get(id)!;
        const next = { ...p, ...patch } as Profile;
        store.set(id, next);
        return next;
      },
      async updateAccess(actorId, userId, access) {
        calls.updateAccess.push({ actorId, userId, access });
        const p = store.get(userId);
        if (!p) throw new AppError('NOT_FOUND', 'User not found');
        const next = { ...p, ...access };
        store.set(userId, next);
        return next;
      },
    },
    users: {
      async inviteStaff(actorId, invite) {
        calls.inviteStaff.push({ actorId, invite });
        return profile('bbbbbbbb-0000-4000-8000-000000000009', invite.role, {
          email: invite.email,
          fullName: invite.fullName,
          canApprove: invite.canApprove,
          jurisdictionId: invite.jurisdictionId,
        });
      },
    },
    jurisdictions: {
      async listActive() {
        return [{ id: JUR, code: 'PB-JAL-C', name: 'Jalandhar Central', stateCode: 'PB', districtCode: 'JAL' }];
      },
      async exists(id) {
        return id === JUR;
      },
    },
    health: { async database() { return true; } },
    instruments: workflow.instruments,
    applications: workflow.applications,
    assignments: workflow.assignments,
    inspections: workflow.inspections,
    labs: workflow.labs,
    evidence: workflow.evidence,
    audit: workflow.audit,
    certificates: workflow.certificates,
    certificateFiles: workflow.certificateFiles,
    reminders: workflow.reminders,
    jobs: workflow.jobs,
    chatbotFeedback,
    ...overrides,
  };

  return { app: createApp(deps), calls, store, workflow, feedbackRows };
}
