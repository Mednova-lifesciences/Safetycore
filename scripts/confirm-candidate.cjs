require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) { console.error('Missing env'); process.exit(1); }
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
(async () => {
  const candidateId = process.argv[2];
  if (!candidateId) { console.error('Usage: node scripts/confirm-candidate.cjs <candidateId>'); process.exit(1); }
  const { data: candidate } = await supabase.from('signal_candidates').select('*').eq('id', candidateId).maybeSingle();
  if (!candidate) { console.error('Candidate not found'); process.exit(1); }
  // Create signal
  const sigRef = `SIG-DEMO-${Date.now()}`;
  const { data: sig } = await supabase.from('signals').insert({ org_id: candidate.org_id, signal_ref: sigRef, product_name: candidate.product_name, meddra_term: candidate.meddra_term, case_count: candidate.observed_count, status: 'Under Validation', detected_by_run_id: candidate.run_id, methodology: candidate.calculation_method, prr_value: candidate.prr_value }).select().single();
  if (!sig) { console.error('Failed to create signal'); process.exit(1); }
  for (const cid of candidate.supporting_case_ids || []) {
    await supabase.from('signal_cases').insert({ signal_id: sig.id, case_id: cid, org_id: candidate.org_id, included_at: new Date().toISOString(), included_by: null, case_number_at_inclusion: null, meddra_term_at_inclusion: candidate.meddra_term });
  }
  const { data: review } = await supabase.from('signal_reviews').insert({ signal_id: sig.id, org_id: candidate.org_id, decision: 'Confirmed Candidate', notes: 'Confirmed via demo script', reviewer_id: null }).select().single();
  await supabase.from('case_audit_events').insert({ org_id: candidate.org_id, entity: 'signal', entity_id: sig.id, action: 'Candidate confirmed and signal created', actor_id: null, actor_name: 'DemoScript', metadata: { candidate_id: candidateId }, created_at: new Date().toISOString() });
  console.log('Confirmed candidate, signal id', sig.id, 'review id', review?.id);
})();
