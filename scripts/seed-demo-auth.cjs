/*
  Seed demo authentication users and map to Demo Organization.
  Uses SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from .env.
  Run: node scripts/seed-demo-auth.cjs
*/
require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const ACCOUNTS = [
  { email: 'demo.manager@example.com', password: 'DemoPass123!', fullName: 'Demo Manager', role: 'PV_MANAGER' },
  { email: 'demo.coordinator@example.com', password: 'DemoPass123!', fullName: 'Demo Coordinator', role: 'PV_COORDINATOR' },
  { email: 'demo.field@example.com', password: 'DemoPass123!', fullName: 'Demo Field', role: 'FIELD_ASSOCIATE' },
];

async function findDemoOrg() {
  const { data, error } = await supabase.from('organizations').select('id').eq('name', 'Demo Organization').maybeSingle();
  if (error) throw error;
  return data?.id;
}

async function ensureProfileAndRole(userId, orgId, fullName, email, role) {
  // Upsert profile
  const { error: pErr } = await supabase.from('profiles').upsert({ id: userId, org_id: orgId, full_name: fullName, email }, { onConflict: 'id' });
  if (pErr) throw pErr;
  // Insert role if not exists
  const { data: existing } = await supabase.from('user_roles').select('*').eq('user_id', userId).eq('role', role).maybeSingle();
  if (!existing) {
    const { error: rErr } = await supabase.from('user_roles').insert({ user_id: userId, role });
    if (rErr) throw rErr;
  }
}

async function createOrGetUser({ email, password }) {
  // Try to find existing auth user via listUsers (may require pagination)
  const listResp = await supabase.auth.admin.listUsers?.({ per_page: 100 });
  const list = listResp?.data?.users || [];
  const found = list.find((u) => u.email === email);
  if (found) return found;

  const { data, error } = await supabase.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) {
    throw error;
  }
  return data.user;
}

async function main() {
  try {
    const orgId = await findDemoOrg();
    if (!orgId) {
      console.error('Demo Organization not found. Ensure migration 20260813161000_demo_seed.sql was applied.');
      process.exit(1);
    }

    for (const acct of ACCOUNTS) {
      console.log('Processing', acct.email);
      const user = await createOrGetUser({ email: acct.email, password: acct.password });
      if (!user) throw new Error('Failed to create or locate user ' + acct.email);
      console.log(' -> user id', user.id);
      await ensureProfileAndRole(user.id, orgId, acct.fullName, acct.email, acct.role);
      console.log(' -> profile and role ensured');
    }

    console.log('Demo auth seeding complete. Credentials:');
    ACCOUNTS.forEach((a) => console.log(`  ${a.email} / ${a.password}`));
    console.log('Sign in via the app using these credentials (email + password).');
  } catch (err) {
    console.error('Seeding failed:', err);
    process.exit(1);
  }
}

main();
