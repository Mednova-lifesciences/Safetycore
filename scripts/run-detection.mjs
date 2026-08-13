// ESM runner: sign in as demo manager and run the detection service
import 'ts-node/esm';
import { supabase } from '../src/integrations/supabase/client.ts';
import { executeSignalDetectionRun } from '../src/lib/signal-detection-service.ts';

async function main() {
  // Sign in as seeded manager
  const email = 'demo.manager@example.com';
  const password = 'DemoPass123!';
  console.log('Signing in as', email);
  const { data: signData, error: signErr } = await supabase.auth.signInWithPassword({ email, password });
  if (signErr) {
    console.error('Sign-in failed', signErr);
    process.exit(1);
  }
  const user = signData.user;
  console.log('Signed in, user id', user.id);

  // Find demo org id
  const { data: orgRow, error: orgErr } = await supabase.from('organizations').select('id').eq('name', 'Demo Organization').maybeSingle();
  if (orgErr || !orgRow) {
    console.error('Failed to find Demo Organization', orgErr);
    process.exit(1);
  }
  const orgId = orgRow.id;

  const config = {
    orgId,
    initiatedById: user.id,
    methodology: 'PRR',
    methodologyVersion: '1.0',
    meddraDictionaryVersion: 'INTERNAL-DEMO',
    minimumCaseCountA: 3,
    minimumCellCount: 5,
    prThreshold: 'potential',
    analysisPeriodStart: new Date('2026-07-01'),
    analysisPeriodEnd: new Date('2026-08-31'),
    caseStatusFilter: ['Submitted', 'Closed'],
  };

  console.log('Executing detection run...');
  const res = await executeSignalDetectionRun(config);
  console.log('Detection run result:', res);
}

main().catch((e) => {
  console.error('Error running detection:', e);
  process.exit(1);
});
