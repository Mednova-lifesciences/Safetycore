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
  const { data, error } = await supabase.from('cases').select('product_name').eq('org_id', orgId).limit(1000);
  if (error) { console.error(error); process.exit(1); }
  const names = Array.from(new Set((data||[]).map(d=>d.product_name))).filter(Boolean);
  console.log('Distinct product_name in cases (Demo Organization):');
  console.log(names);
  process.exit(0);
})();
