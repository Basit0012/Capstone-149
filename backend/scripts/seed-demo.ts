/**
 * Creates clearly labelled DEMO accounts in the linked Supabase project.
 *
 *   DEMO_PASSWORD="<choose one, 12+ chars>" npm run seed:demo
 *
 * - Safe to re-run: existing demo users are left alone (roles are re-applied).
 * - Uses the service-role key from backend/.env; run it only from a trusted machine.
 * - Never run against a production project.
 */
import { createClient } from '@supabase/supabase-js';
import { loadDotEnv, parseConfig } from '../src/config/env.js';

type DemoUser = {
  email: string;
  fullName: string;
  role: 'merchant' | 'admin' | 'officer' | 'lab';
  canApprove?: boolean;
  organization?: string;
  phone?: string;
};

const DEMO_USERS: DemoUser[] = [
  { email: 'admin.demo@example.com', fullName: 'Demo Administrator', role: 'admin', canApprove: true, organization: 'MetriVerify Demo Office' },
  { email: 'officer.demo@example.com', fullName: 'Demo Inspection Officer', role: 'officer', organization: 'MetriVerify Demo Office' },
  { email: 'approver.demo@example.com', fullName: 'Demo Senior Officer', role: 'officer', canApprove: true, organization: 'MetriVerify Demo Office' },
  { email: 'lab.demo@example.com', fullName: 'Demo Calibration Lab', role: 'lab', organization: 'Demo Accredited Laboratory' },
  { email: 'merchant.demo@example.com', fullName: 'Demo Merchant', role: 'merchant', organization: 'Demo General Store', phone: '+91 98765 00001' },
  { email: 'merchant2.demo@example.com', fullName: 'Second Demo Merchant', role: 'merchant', organization: 'Demo Fuel Station', phone: '+91 98765 00002' },
];

const DEMO_JURISDICTION_CODE = 'PB-JAL-C';

async function main() {
  loadDotEnv();
  const config = parseConfig(process.env);
  const password = process.env.DEMO_PASSWORD ?? '';
  if (password.length < 12) {
    throw new Error('Set DEMO_PASSWORD (at least 12 characters) in the environment before seeding.');
  }
  if (config.nodeEnv === 'production') {
    throw new Error('Refusing to seed demo users when NODE_ENV=production.');
  }

  const db = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: jur, error: jurError } = await db
    .from('jurisdictions')
    .select('id')
    .eq('code', DEMO_JURISDICTION_CODE)
    .single();
  if (jurError || !jur) throw new Error(`Jurisdiction ${DEMO_JURISDICTION_CODE} not found. Run supabase/seed.sql first.`);

  for (const u of DEMO_USERS) {
    let userId: string | undefined;
    const { data: created, error } = await db.auth.admin.createUser({
      email: u.email,
      password,
      email_confirm: true,
      user_metadata: { full_name: u.fullName, demo: true },
    });

    if (created?.user) {
      userId = created.user.id;
      console.log(`created  ${u.email}`);
    } else if (error && /already|registered|exists/i.test(error.message)) {
      const { data: existing } = await db.from('profiles').select('id').eq('email', u.email).single();
      userId = existing?.id as string | undefined;
      console.log(`exists   ${u.email}`);
    } else {
      throw new Error(`Could not create ${u.email}: ${error?.message}`);
    }
    if (!userId) throw new Error(`No profile found for ${u.email}`);

    // Bootstrap grant: done directly with the service role because the very
    // first administrator cannot be granted by another administrator.
    const { error: updError } = await db
      .from('profiles')
      .update({
        full_name: u.fullName,
        role: u.role,
        can_approve: u.canApprove ?? false,
        organization: u.organization ?? '',
        phone: u.phone ?? null,
        jurisdiction_id: jur.id,
      })
      .eq('id', userId);
    if (updError) throw new Error(`Could not set role for ${u.email}: ${updError.message}`);

    await db.from('audit_logs').insert({
      action: 'user.demo_seeded',
      entity_type: 'profile',
      entity_id: userId,
      after_state: { role: u.role, can_approve: u.canApprove ?? false },
      metadata: { source: 'scripts/seed-demo.ts' },
    });
  }

  console.log('\nDemo accounts are ready. Sign in with the DEMO_PASSWORD you provided.');
}

main().catch((err) => {
  console.error((err as Error).message);
  process.exit(1);
});
