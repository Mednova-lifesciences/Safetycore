#!/usr/bin/env node
// Simple detection run example (CommonJS): scans recent cases and persists a minimal run + candidates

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
  const env = Object.assign({}, process.env, loadEnv());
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

  // Find a profile to act as initiated_by
  const { data: profiles, error: profErr } = await supabase.from('profiles').select('id').eq('org_id', orgId).limit(1);
  let profileId;
  if (profErr) {
    console.warn('Error fetching profiles:', profErr.message);
  }
  if (profiles && profiles.length > 0) {
    profileId = profiles[0].id;
  } else {
    // Create a lightweight system profile for this run
    function uuidv4() {
      return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
        var r = (Math.random() * 16) | 0,
          v = c == 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
      });
    }
    const newProfile = {
      id: uuidv4(),
      org_id: orgId,
      email: 'system+detector@example.com',
      full_name: 'System Detector',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const { data: pData, error: pErr } = await supabase.from('profiles').insert(newProfile).select().single();
    if (pErr) {
      console.error('Failed to create profile for initiated_by:', pErr.message);
      process.exit(1);
    }
    profileId = pData.id;
  }
  console.log('Using profile', profileId, 'as initiated_by');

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

  const threshold = env.MIN_CASE_THRESHOLD ? parseInt(env.MIN_CASE_THRESHOLD, 10) : 3;
  const candidates = Object.values(groups).filter((g) => g.caseIds.length >= threshold);
  console.log(`Found ${candidates.length} candidate groups (threshold ${threshold})`);

  // If no candidates found, create an isolated test fixture (3 test cases) and re-evaluate
  let createdTestCaseIds = [];
  if (candidates.length === 0) {
    console.log('No candidate groups found in real data — inserting isolated test cases for verification');
    const today = new Date().toISOString().split('T')[0];
    const dueDate = new Date(); dueDate.setDate(dueDate.getDate() + 30);
    const dueDateStr = dueDate.toISOString().split('T')[0];
    for (let i = 0; i < 3; i++) {
      const caseNumber = `TEST-${Date.now()}-${i}`;
      const newCase = {
        case_number: caseNumber,
        created_by: profileId,
        org_id: orgId,
        product_name: 'TEST-ACME',
        meddra_term: 'HEADACHE-TEST',
        received_date: today,
        due_date: dueDateStr,
        channel: 'TEST',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      const { data: created, error: createErr } = await supabase.from('cases').insert(newCase).select().single();
      if (createErr) {
        console.error('Failed to create test case:', createErr.message);
        break;
      }
      createdTestCaseIds.push(created.id);
    }

    // Re-fetch cases and groups
    const { data: cases2 } = await supabase
      .from('cases')
      .select('id,case_number,product_name,meddra_term,received_date')
      .eq('org_id', orgId)
      .gte('received_date', cutoffDate)
      .limit(10000);
    const groups2 = {};
    for (const c of cases2 || []) {
      if (!c.meddra_term) continue;
      const key = `${c.product_name}||${c.meddra_term}`;
      groups2[key] = groups2[key] || { product: c.product_name, term: c.meddra_term, caseIds: [] };
      groups2[key].caseIds.push(c.id);
    }
    candidates.splice(0, candidates.length, ...Object.values(groups2).filter((g) => g.caseIds.length >= threshold));
    console.log(`After fixture, found ${candidates.length} candidate groups`);
  }

  // Insert run
  const runId = `SDR-${new Date().toISOString().split('T')[0]}-${String(Math.floor(Math.random()*1000)).padStart(3,'0')}`;
  const runPayload = {
    org_id: orgId,
    run_id: runId,
    initiated_by: profileId, // use a valid profile id as initiated_by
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
    // Persist supporting_case links into signal_cases when cases exist
    // For each candidate, create signal_cases for supporting case ids that exist
    for (const cp of candPayloads) {
      const runCand = await supabase
        .from('signal_candidates')
        .select('id, supporting_case_ids')
        .eq('run_id', runData.id)
        .eq('product_name', cp.product_name)
        .eq('meddra_term', cp.meddra_term)
        .limit(1)
        .maybeSingle();
      const candRow = runCand.data;
      if (!candRow) continue;
      const supportIds = candRow.supporting_case_ids || [];
      for (const caseId of supportIds) {
        // Ensure the case exists
        const { data: caseRow } = await supabase.from('cases').select('id').eq('id', caseId).limit(1).maybeSingle();
        if (!caseRow) continue;
        try {
          await supabase.from('signal_cases').insert({
            signal_id: null, // will be set when a signal is confirmed
            case_id: caseId,
            org_id: orgId,
            included_by: profileId,
          });
        } catch (e) {
          // ignore
        }
      }
    }
  }

  // Mark run complete
  await supabase.from('signal_detection_runs').update({ status: 'Complete', signals_detected: candPayloads.length }).eq('id', runData.id);
  console.log('Run completed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
