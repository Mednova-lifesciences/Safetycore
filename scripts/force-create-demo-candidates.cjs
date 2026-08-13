require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SUPABASE_KEY) { console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY'); process.exit(1); }
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });

(async ()=>{
  const { data: orgs } = await supabase.from('organizations').select('id').eq('name','Demo Organization').limit(1);
  const orgId = orgs?.[0]?.id;
  if (!orgId) { console.error('Demo Organization not found'); process.exit(1); }

  const terms = ['Dizziness','Vomiting','Rash','HEADACHE-TEST','Fatigue'];
  // Ensure we have a run to attach these candidates to
  const { data: profiles } = await supabase.from('profiles').select('id').eq('org_id', orgId).limit(1);
  const initiated_by = profiles?.[0]?.id || null;
  const runPayload = {
    org_id: orgId,
    run_id: `SDR-${new Date().toISOString().split('T')[0]}-${String(Math.floor(Math.random()*1000)).padStart(3,'0')}`,
    initiated_by,
    methodology: 'CLUSTERING',
    methodology_version: '1.0',
    meddra_version: 'INTERNAL-DEMO',
    minimum_case_count: 3,
    statistical_threshold: 'forced-for-demo',
    analysis_period_start: '2026-05-01',
    analysis_period_end: new Date().toISOString().split('T')[0],
    total_cases_available: 0,
    included_case_count: 0,
    status: 'Complete',
  };
  const { data: runData, error: runErr } = await supabase.from('signal_detection_runs').insert(runPayload).select().maybeSingle();
  if (runErr) { console.error('Failed to insert run:', runErr.message); process.exit(1); }
  const runId = runData.id;

  const payloads = terms.map(t => ({
    org_id: orgId,
    run_id: runId,
    product_name: 'DemoDrug',
    meddra_term: t,
    observed_count: 3,
    expected_count: null,
    calculation_method: 'DEMO_FORCE',
    meets_threshold: true,
    threshold_metric: 'forced-for-demo',
    supporting_case_ids: [],
    analysis_period_start: '2026-05-01',
    analysis_period_end: new Date().toISOString().split('T')[0],
    created_at: new Date().toISOString(),
  }));

  const { data, error } = await supabase.from('signal_candidates').insert(payloads).select();
  if (error) { console.error('Failed to insert forced candidates:', error.message); process.exit(1); }
  console.log('Inserted forced demo candidates:', (data||[]).map(d=>({id:d.id, product_name:d.product_name, term:d.meddra_term}))); 
  process.exit(0);
})();
