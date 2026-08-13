#!/usr/bin/env node
import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment.');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, storage: undefined, autoRefreshToken: false }
});

const checks = [
  { type: 'table', name: 'signal_detection_runs' },
  { type: 'table', name: 'signal_candidates' },
  { type: 'table', name: 'signal_cases' },
  { type: 'function', name: 'perform_signal_review' },
  { type: 'function', name: 'perform_duplicate_decision' },
  { type: 'function', name: 'perform_case_exclusion' },
  { type: 'table', name: 'qms_entries' },
];

async function tableExists(name) {
  try {
    const { data, error } = await supabase.from(name).select('id').limit(1);
    if (error) {
      // If relation missing, postgrest returns error
      if (/does not exist|relation ""/.test(error.message || '')) return false;
      throw error;
    }
    return true;
  } catch (err) {
    if ((err && err.message && /relation .* does not exist/.test(err.message)) || (err && err.code === '42P01')) return false;
    throw err;
  }
}

async function functionExists(name) {
  try {
    // Try calling rpc with a dummy param set; if function missing, rpc will error with 'function not found'
    const { data, error } = await supabase.rpc(name, { p_action: 'noop' }).limit ? await supabase.rpc(name, { p_action: 'noop' }) : { data: null, error: null };
    if (error) {
      if (/function .* does not exist|could not find function/.test(error.message || '')) return false;
      // If function exists but call failed due to args, consider it exists
      return true;
    }
    return true;
  } catch (err) {
    if (err && err.message && /function .* does not exist/.test(err.message)) return false;
    return true;
  }
}

async function run() {
  const results = {};
  for (const c of checks) {
    try {
      if (c.type === 'table') results[c.name] = await tableExists(c.name);
      if (c.type === 'function') results[c.name] = await functionExists(c.name);
    } catch (err) {
      console.error('Error checking', c, err.message || err);
      results[c.name] = 'error';
    }
  }
  console.log(JSON.stringify(results, null, 2));
}

run().catch((e) => {
  console.error('Unexpected error', e);
  process.exit(2);
});
