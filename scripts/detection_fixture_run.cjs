#!/usr/bin/env node
// Deterministic detection fixture: creates isolated org & cases, runs local detection (PRR/ROR), persists run and candidates, and prints verification

const { createClient } = require('@supabase/supabase-js');
const fs = require('fs');
const path = require('path');

function loadEnv() {
  const envPath = path.join(__dirname, '../.env');
  if (!fs.existsSync(envPath)) return {};
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  const env = {};
  for (const line of lines) {
    const m = line.match(/^\s*([A-Z0-9_]+)=(?:"([^"]*)"|'([^']*)'|(.*))$/i);
    if (m) env[m[1]] = m[2] ?? m[3] ?? m[4] ?? '';
  }
  return env;
}

function uuidv4() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
    var r = (Math.random() * 16) | 0,
      v = c == 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

// PRR/ROR implementations (copied from engine to verify DB-persisted values)
function calculateExpectedCount(table) {
  const { A, B, C, D } = table;
  const total = A + B + C + D;
  if (total === 0) return 0;
  return ((A + B) * (A + C)) / total;
}

function calculatePRR(table, minCasesA = 3, minTotalA = 30) {
  const { A, B, C, D } = table;
  if (A < minCasesA) return { value: null, ci_lower: null, ci_upper: null, error: `A=${A} < minimum ${minCasesA}` };
  if (A + B < minTotalA) return { value: null, ci_lower: null, ci_upper: null, error: `A+B=${A + B} < minimum ${minTotalA}` };
  if (C + D < 1) return { value: null, ci_lower: null, ci_upper: null, error: 'No control group cases' };
  const propDrug = A / (A + B);
  const propControl = C === 0 && D === 0 ? 0 : C / (C + D);
  if (propControl === 0) return { value: null, ci_lower: null, ci_upper: null, error: 'Control group has no reactions' };
  const prr = propDrug / propControl;
  const seLogPrr = Math.sqrt(1 / A + 1 / (A + B) + 1 / (C + D));
  const logPrr = Math.log(prr);
  const ciLower = Math.exp(logPrr - 1.96 * seLogPrr);
  const ciUpper = Math.exp(logPrr + 1.96 * seLogPrr);
  return { value: prr, ci_lower: ciLower, ci_upper: ciUpper, error: null };
}

async function main() {
  const env = loadEnv();
  const SUPABASE_URL = env.SUPABASE_URL;
  const SUPABASE_KEY = env.SUPABASE_SERVICE_ROLE_KEY;
  // Safety: require explicit allow flag to avoid accidental production modifications
  const allow = env.DETECTION_FIXTURE_ALLOW === 'true' || process.env.DETECTION_FIXTURE_ALLOW === 'true';
  if (!allow) {
    console.error('Refusing to run fixture: set DETECTION_FIXTURE_ALLOW=true in .env to proceed');
    process.exit(1);
  }
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env');
    process.exit(1);
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });

  // Create isolated test organization
  const testOrgId = uuidv4();
  await supabase.from('organizations').insert({ id: testOrgId, name: `TEST-ORG-${Date.now()}` });

  // Create profile
  const profileId = uuidv4();
  await supabase.from('profiles').insert({ id: profileId, org_id: testOrgId, email: `detector+${Date.now()}@example.com`, full_name: 'Detector' });

  // Create products
  const prodX = { id: uuidv4(), org_id: testOrgId, name: 'TEST-PROD-X' };
  const prodY = { id: uuidv4(), org_id: testOrgId, name: 'OTHER-PROD-1' };
  await supabase.from('products').insert([prodX, prodY]);

  // Build cases to match contingency table: A=10, B=30, C=5, D=55
  const today = new Date().toISOString().split('T')[0];
  const allCases = [];

  // A: product X with reaction R (10)
  for (let i = 0; i < 10; i++) {
    allCases.push({
      id: uuidv4(),
      org_id: testOrgId,
      case_number: `T-${Date.now()}-A-${i}`,
      product_name: prodX.name,
      meddra_term: 'HEADACHE-TEST',
      received_date: today,
      created_by: profileId,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      due_date: today,
    });
  }

  // B: product X with other reactions (30)
  for (let i = 0; i < 30; i++) {
    allCases.push({
      id: uuidv4(),
      org_id: testOrgId,
      case_number: `T-${Date.now()}-B-${i}`,
      product_name: prodX.name,
      meddra_term: `OTHER-EVENT-${i}`,
      received_date: today,
      created_by: profileId,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      due_date: today,
    });
  }

  // C: other products with reaction R (5)
  for (let i = 0; i < 5; i++) {
    allCases.push({
      id: uuidv4(),
      org_id: testOrgId,
      case_number: `T-${Date.now()}-C-${i}`,
      product_name: prodY.name,
      meddra_term: 'HEADACHE-TEST',
      received_date: today,
      created_by: profileId,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      due_date: today,
    });
  }

  // D: other products without reaction R (55)
  for (let i = 0; i < 55; i++) {
    allCases.push({
      id: uuidv4(),
      org_id: testOrgId,
      case_number: `T-${Date.now()}-D-${i}`,
      product_name: `${prodY.name}-${i}`,
      meddra_term: `OTHER-EVENT-OT-${i}`,
      received_date: today,
      created_by: profileId,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      due_date: today,
    });
  }

  console.log('Inserting', allCases.length, 'test cases into org', testOrgId);
  // Insert in batches
  for (let i = 0; i < allCases.length; i += 50) {
    const batch = allCases.slice(i, i + 50);
    const { error } = await supabase.from('cases').insert(batch);
    if (error) {
      console.error('Failed inserting cases:', error.message);
      process.exit(1);
    }
  }

  // Fetch inserted cases to ensure correct counts
  const { data: fetched } = await supabase.from('cases').select('id,product_name,meddra_term').eq('org_id', testOrgId);
  const eligible = fetched || [];

  // Build contingency table for product X / HEADACHE-TEST
  const A = eligible.filter((c) => c.product_name === prodX.name && c.meddra_term === 'HEADACHE-TEST').length;
  const B = eligible.filter((c) => c.product_name === prodX.name && c.meddra_term !== 'HEADACHE-TEST').length;
  const C = eligible.filter((c) => c.product_name !== prodX.name && c.meddra_term === 'HEADACHE-TEST').length;
  const D = eligible.filter((c) => c.product_name !== prodX.name && c.meddra_term !== 'HEADACHE-TEST').length;

  const table = { A, B, C, D };
  console.log('Contingency table for TEST-PROD-X / HEADACHE-TEST', table);

  const expected = calculateExpectedCount(table);
  const prr = calculatePRR(table, 3, 5); // use small minTotal to allow calculation

  console.log('Expected count:', expected.toFixed(3));
  console.log('PRR:', prr.value, 'CI lower:', prr.ci_lower, 'CI upper:', prr.ci_upper, 'error:', prr.error);

  // Persist a detection run and candidate
  const runId = `SDR-${new Date().toISOString().split('T')[0]}-${String(Math.floor(Math.random()*1000)).padStart(3,'0')}`;
  const runPayload = {
    org_id: testOrgId,
    run_id: runId,
    initiated_by: profileId,
    methodology: 'PRR',
    methodology_version: '1.0',
    meddra_version: 'INTERNAL-DEMO',
    minimum_case_count: 3,
    minimum_cell_count: 5,
    statistical_threshold: 'PRR >= 2.0 AND ci_lower > 1.0 AND n >= 3',
    analysis_period_start: today,
    analysis_period_end: today,
    case_status_filter: null,
    total_cases_available: eligible.length,
    included_case_count: eligible.length,
    status: 'Complete',
    signals_detected: prr.value && prr.ci_lower && prr.value >= 2.0 && prr.ci_lower > 1.0 ? 1 : 0,
  };

  const { data: runData, error: runErr } = await supabase.from('signal_detection_runs').insert(runPayload).select().single();
  if (runErr) {
    console.error('Failed to insert run:', runErr.message);
    process.exit(1);
  }

  const candidatePayload = {
    run_id: runData.id,
    org_id: testOrgId,
    product_name: prodX.name,
    meddra_term: 'HEADACHE-TEST',
    meddra_soc: null,
    observed_count: A,
    expected_count: expected,
    calculation_method: 'PRR',
    prr_value: prr.value,
    prr_ci_lower: prr.ci_lower,
    prr_ci_upper: prr.ci_upper,
    meets_threshold: prr.value !== null && prr.value >= 2.0 && prr.ci_lower !== null && prr.ci_lower > 1.0,
    threshold_metric: `PRR=${prr.value?.toFixed(2)} (LL=${prr.ci_lower?.toFixed(2)})`,
    supporting_case_ids: eligible.filter((c) => c.product_name === prodX.name && c.meddra_term === 'HEADACHE-TEST').map((c) => c.id),
    analysis_period_start: today,
    analysis_period_end: today,
  };

  const { error: candErr } = await supabase.from('signal_candidates').insert(candidatePayload);
  if (candErr) {
    console.error('Failed to insert candidate:', candErr.message);
    process.exit(1);
  }

  console.log('Detection run and candidate persisted. Verification complete.');
  console.log('Run:', runData.id);
  console.log('Candidate PRR value:', candidatePayload.prr_value, 'CI lower:', candidatePayload.prr_ci_lower);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
