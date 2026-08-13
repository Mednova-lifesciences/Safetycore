require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in env');
  process.exit(1);
}
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
(async () => {
  const { data, error } = await supabase.from('signal_candidates').select('*').order('created_at', { ascending: false }).limit(20);
  if (error) { console.error('Error', error); process.exit(1); }
  console.log('Recent candidates (up to 20):');
  data.forEach((c) => {
    console.log(JSON.stringify({ id: c.id, product_name: c.product_name, meddra_term: c.meddra_term, observed_count: c.observed_count, meets_threshold: c.meets_threshold, supporting_case_ids: c.supporting_case_ids, created_at: c.created_at, converted_to_signal_id: c.converted_to_signal_id }, null, 2));
  });
  process.exit(0);
})();
