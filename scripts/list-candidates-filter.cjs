require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SUPABASE_KEY) { console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY'); process.exit(1); }
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });

(async ()=>{
  const product = process.argv[2] || 'TEST-ACME';
  const term = process.argv[3] || 'HEADACHE-TEST';
  const { data, error } = await supabase.from('signal_candidates').select('*').eq('product_name', product).eq('meddra_term', term).order('created_at', { ascending: false }).limit(20);
  if (error) { console.error('Error', error); process.exit(1); }
  console.log(`Found ${data.length} candidates for ${product} / ${term}`);
  data.forEach(c => console.log(c.id, c.product_name, c.meddra_term, c.observed_count, c.created_at, 'converted_to_signal_id=', c.converted_to_signal_id));
  process.exit(0);
})();
