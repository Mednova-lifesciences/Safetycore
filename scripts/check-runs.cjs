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
  const { data: runs, error: rErr } = await supabase.from('signal_detection_runs').select('*').order('created_at', { ascending: false }).limit(5);
  if (rErr) { console.error('Error fetching runs', rErr); process.exit(1); }
  console.log('Recent detection runs:', (runs || []).length);
  for (const r of runs) {
    console.log('- Run:', r.run_id, 'status', r.status, 'signals_detected', r.signals_detected, 'id', r.id);
    const { data: candidates } = await supabase.from('signal_candidates').select('*').eq('run_id', r.id);
    console.log('  candidates:', (candidates || []).length);
    for (const c of candidates) console.log('   ->', c.product_name, c.meddra_term, c.observed_count, 'meets?', c.meets_threshold);
  }
})();
