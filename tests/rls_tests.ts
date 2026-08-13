/**
 * RLS / Authorization tests.
 * These tests run only when SUPABASE_TEST_URL, SUPABASE_MANAGER_KEY and SUPABASE_USER_KEY are set.
 * They verify that non-managers cannot perform RPC confirm/refute and cannot perform direct table updates.
 */
import { strict as assert } from 'assert';
import { createClient } from '@supabase/supabase-js';

const TEST_URL = process.env.SUPABASE_TEST_URL;
const MANAGER_KEY = process.env.SUPABASE_MANAGER_KEY;
const USER_KEY = process.env.SUPABASE_USER_KEY;

if (!TEST_URL || !MANAGER_KEY || !USER_KEY) {
  console.log('Skipping RLS tests: test env not configured');
  process.exit(0);
}

async function run() {
  const manager = createClient(TEST_URL, MANAGER_KEY, { auth: { persistSession: false } });
  const user = createClient(TEST_URL, USER_KEY, { auth: { persistSession: false } });

  // Create isolated org and two users via service role would be typical; here we assume keys are scoped to test org
  // Insert a dummy candidate as manager
  const { data: candidate } = await manager.from('signal_candidates').insert({ org_id: (await manager.auth.getUser()).data.user?.user_metadata?.org_id, run_id: null, product_name: 'TESTPROD', meddra_term: 'HEADACHE', observed_count: 5, supporting_case_ids: [], calculation_method: 'PRR', meets_threshold: true }).select().single();
  if (!candidate) throw new Error('Failed to insert candidate as manager');

  // Non-manager (user) should not be able to call perform_signal_review confirm_candidate
  const { data: rpcData, error: rpcError } = await user.rpc('perform_signal_review', { p_signal_id: null, p_candidate_id: candidate.id, p_action: 'confirm_candidate', p_notes: 'test' } as any);
  assert(rpcError, 'Non-manager RPC call should be rejected');

  // Non-manager should not be able to directly update signal_candidates.meets_threshold
  const { error: upErr } = await user.from('signal_candidates').update({ meets_threshold: false }).eq('id', candidate.id);
  assert(upErr, 'Non-manager direct update should be rejected by RLS');

  // Manager can confirm via RPC
  const { data: ok, error: okErr } = await manager.rpc('perform_signal_review', { p_signal_id: null, p_candidate_id: candidate.id, p_action: 'confirm_candidate', p_notes: 'manager confirmation' } as any);
  if (okErr) throw okErr;

  console.log('RLS tests passed');
}

run().catch((err) => {
  console.error('RLS tests failed', err);
  process.exit(1);
});
