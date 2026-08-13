require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SUPABASE_KEY) { console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY'); process.exit(1); }
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });

(async () => {
  const { data: orgs } = await supabase.from('organizations').select('id').eq('name', 'Demo Organization').limit(1);
  const orgId = orgs?.[0]?.id;
  if (!orgId) { console.error('Demo Organization not found'); process.exit(1); }

  const clusters = [
    { product: 'DemoDrug-Plus', term: 'Dizziness' },
    { product: 'TestDrug', term: 'Vomiting' },
    { product: 'ToyDrug', term: 'Rash' },
    { product: 'NovelCompound', term: 'HEADACHE-TEST' },
    { product: 'SampleThera', term: 'Fatigue' },
  ];

  const inserted = [];
  for (const c of clusters) {
    const { data: cases } = await supabase.from('cases').select('id').eq('org_id', orgId).eq('product_name', c.product).eq('meddra_term', c.term);
    const ids = (cases || []).map(x => x.id);
    if (ids.length === 0) {
      console.warn('No cases for', c.product, c.term);
      continue;
    }
    const payload = {
      org_id: orgId,
      run_id: null,
      product_name: c.product,
      meddra_term: c.term,
      observed_count: ids.length,
      expected_count: null,
      calculation_method: 'DEMO_SEED',
      meets_threshold: true,
      threshold_metric: 'seeded',
      supporting_case_ids: ids,
      analysis_period_start: '2026-05-01',
      analysis_period_end: new Date().toISOString().split('T')[0],
      created_at: new Date().toISOString(),
    };
    const { data: d, error } = await supabase.from('signal_candidates').insert(payload).select().maybeSingle();
    if (error) { console.error('Failed to insert candidate for', c, error.message); continue; }
    inserted.push(d?.id || null);
    console.log('Inserted candidate for', c.product, c.term, 'ids=', ids.length);
  }
  console.log('Done. Inserted candidates:', inserted.length);
  process.exit(0);
})();
