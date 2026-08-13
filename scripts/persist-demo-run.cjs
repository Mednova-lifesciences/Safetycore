require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

(async () => {
  // Find demo org
  const { data: org } = await supabase.from('organizations').select('id').eq('name', 'Demo Organization').maybeSingle();
  if (!org) { console.error('Demo Organization not found'); process.exit(1); }
  const orgId = org.id;

  // Find demo manager user to set initiated_by
  const { data: mgrProfile } = await supabase.from('profiles').select('id').eq('email', 'manager@example.com').maybeSingle();
  const initiatedBy = mgrProfile?.id || null;

  // Collect supporting cases for DemoDrug + Nausea
  const { data: cases } = await supabase.from('cases').select('id, case_number').eq('org_id', orgId).eq('product_name', 'DemoDrug').eq('meddra_term', 'Nausea');
  const ids = (cases || []).map((c) => c.id);
  if (ids.length < 3) {
    console.error('Not enough supporting cases for DemoDrug/Nausea:', ids.length);
    process.exit(1);
  }

  // Find product id for DemoDrug
  const { data: prod } = await supabase.from('products').select('id').eq('org_id', orgId).eq('name', 'DemoDrug').maybeSingle();
  const productId = prod?.id || null;

  // Insert detection run (align with current schema)
  const runId = `SDR-${new Date().toISOString().split('T')[0]}-${String(Math.floor(Math.random()*1000)).padStart(3,'0')}`;
  const runPayload = {
    org_id: orgId,
    run_id: runId,
    run_date: new Date().toISOString().split('T')[0],
    initiated_by: initiatedBy,
    initiated_at: new Date().toISOString(),
    methodology: 'PRR',
    methodology_version: '1.0',
    meddra_version: 'INTERNAL-DEMO',
    minimum_case_count: 3,
    minimum_cell_count: 5,
    statistical_threshold: 'PRR demo threshold',
    analysis_period_start: '2026-07-01',
    analysis_period_end: '2026-08-31',
    case_status_filter: 'Submitted,Closed',
    total_cases_available: 100,
    included_case_count: ids.length,
    excluded_case_count: 0,
    excluded_duplicate_count: 0,
    excluded_manual_count: 0,
    status: 'Complete',
    signals_detected: 1,
  };

  const { data: runRow, error: runErr } = await supabase.from('signal_detection_runs').insert(runPayload).select().single();
  if (runErr) { console.error('Failed to insert run', runErr); process.exit(1); }

  // Insert candidate
  const candidatePayload = {
    run_id: runRow.id,
    org_id: orgId,
    product_id: productId,
    product_name: 'DemoDrug',
    meddra_term: 'Nausea',
    meddra_soc: 'Gastrointestinal disorders',
    observed_count: ids.length,
    expected_count: 1.2,
    calculation_method: 'PRR',
    prr_value: 3.4,
    prr_ci_lower: 2.1,
    prr_ci_upper: 5.6,
    meets_threshold: true,
    threshold_metric: 'potential',
    supporting_case_ids: ids,
    case_count_in_period: ids.length,
    case_count_all_time: ids.length,
    analysis_period_start: '2026-07-01',
    analysis_period_end: '2026-08-31',
  };

  const { data: candRow, error: candErr } = await supabase.from('signal_candidates').insert(candidatePayload).select().single();
  if (candErr) { console.error('Failed to insert candidate', candErr); process.exit(1); }

  console.log('Inserted demo run', runId, 'runRow.id', runRow.id, 'candidate.id', candRow.id);
})();
