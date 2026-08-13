#!/usr/bin/env node
// Simple detection run example: scans recent cases and persists a minimal run + candidates

const fs = require('fs');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

function loadEnv() {
  const envPath = path.join(__dirname, '../.env');
  if (!fs.existsSync(envPath)) return {};
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  const env = {};
  for (const line of lines) {
    const m = line.match(/^\s*([A-Z0-9_]+)=(?:"([^"]*)"|'([^']*)'|(.*))$/i);
    if (m) {
      env[m[1]] = m[2] ?? m[3] ?? m[4] ?? '';
    }
  }
  return env;
}

async function main() {
  const env = loadEnv();
  const SUPABASE_URL = env.SUPABASE_URL;
  const SUPABASE_KEY = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env');
    process.exit(1);
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });

  // Choose an org: first organization
  const { data: orgs, error: orgErr } = await supabase.from('organizations').select('*').limit(1);
  if (orgErr || !orgs || orgs.length === 0) {
    console.error('Failed to fetch organization:', orgErr?.message || 'no orgs');
    process.exit(1);
  }
  const orgId = orgs[0].id;
  console.log('Using org', orgId);

  // Fetch recent cases (90 days)
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 90);
  const cutoffDate = cutoff.toISOString().split('T')[0];

  const { data: cases, error: casesErr } = await supabase
    .from('cases')
    .select('id,case_number,product_name,meddra_term,received_date')
    .eq('org_id', orgId)
    .gte('received_date', cutoffDate)
    .limit(10000);

  if (casesErr) {
    console.error('Failed to fetch cases:', casesErr.message);
    process.exit(1);
  }

  console.log(`Fetched ${cases.length} cases`);

  // Group by product + term
  const groups = {};
  for (const c of cases) {
    if (!c.meddra_term) continue;
    const key = `${c.product_name}||${c.meddra_term}`;
    groups[key] = groups[key] || { product: c.product_name, term: c.meddra_term, caseIds: [] };
    groups[key].caseIds.push(c.id);
  }

  const threshold = 3;
  const candidates = Object.values(groups).filter((g) => g.caseIds.length >= threshold);
  console.log(`Found ${candidates.length} candidate groups (threshold ${threshold})`);

  // Insert run
  const runId = `SDR-${new Date().toISOString().split('T')[0]}-${String(Math.floor(Math.random()*1000)).padStart(3,'0')}`;
  const runPayload = {
    org_id: orgId,
    run_id: runId,
    initiated_by: orgs[0].id, // use org id as initiated_by for demo
    methodology: 'CLUSTERING',
    methodology_version: '1.0',
    meddra_version: 'INTERNAL-DEMO',
    minimum_case_count: threshold,
    statistical_threshold: `count >= ${threshold}`,
    analysis_period_start: cutoffDate,
    analysis_period_end: new Date().toISOString().split('T')[0],
    case_status_filter: null,
    total_cases_available: cases.length,
    included_case_count: cases.length,
    status: 'In Progress',
  };

  const { data: runData, error: runErr } = await supabase.from('signal_detection_runs').insert(runPayload).select().single();
  if (runErr) {
    console.error('Failed to insert run:', runErr.message);
    process.exit(1);
  }
  console.log('Inserted run', runData.id);

  // Insert candidates
  const candPayloads = candidates.map((g) => ({
    run_id: runData.id,
    org_id: orgId,
    product_name: g.product,
    meddra_term: g.term,
    observed_count: g.caseIds.length,
    expected_count: null,
    calculation_method: 'CLUSTERING',
    meets_threshold: true,
    threshold_metric: `count >= ${threshold}`,
    supporting_case_ids: g.caseIds,
    analysis_period_start: cutoffDate,
    analysis_period_end: new Date().toISOString().split('T')[0],
  }));

  if (candPayloads.length > 0) {
    const { error: candErr } = await supabase.from('signal_candidates').insert(candPayloads);
    if (candErr) {
      console.error('Failed to insert candidates:', candErr.message);
      process.exit(1);
    }
    console.log('Inserted', candPayloads.length, 'candidates');
  }

  // Mark run complete
  await supabase.from('signal_detection_runs').update({ status: 'Complete', signals_detected: candPayloads.length }).eq('id', runData.id);
  console.log('Run completed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
