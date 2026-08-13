require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
(async () => {
  const { data, error } = await supabase.from('signal_candidates').select('*').limit(1).order('created_at', { ascending: false });
  if (error) { console.error('Error', error); process.exit(1); }
  console.log('Sample candidate keys:', Object.keys((data || [])[0] || {}));
})();
