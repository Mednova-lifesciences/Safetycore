#!/usr/bin/env node
// Debug FK: inspect foreign key constraints on signal_detection_runs and check the profile row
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

async function main(){
  const env = loadEnv();
  const SUPABASE_URL = env.SUPABASE_URL;
  const SUPABASE_KEY = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!SUPABASE_URL || !SUPABASE_KEY) { console.error('Missing SUPABASE_URL or key'); process.exit(1); }
  const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

  console.log('Listing FK constraints for signal_detection_runs');
  const fkSql = `
    SELECT tc.constraint_name, tc.table_name, kcu.column_name, ccu.table_name AS foreign_table_name, ccu.column_name AS foreign_column_name
    FROM information_schema.table_constraints AS tc
    JOIN information_schema.key_column_usage AS kcu
      ON tc.constraint_name = kcu.constraint_name
    JOIN information_schema.constraint_column_usage AS ccu
      ON ccu.constraint_name = tc.constraint_name
    WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_name = 'signal_detection_runs';
  `;
  try {
    const { data: fks, error: fkErr } = await supabase.rpc('sql', { query: fkSql });
    if (fkErr) {
      console.log('RPC returned error querying information_schema:', fkErr.message);
    } else {
      console.log('FKs:', fks);
    }
  } catch (err) {
    console.log('Could not query information_schema via RPC. RPC probably unavailable.');
  }

  console.log('\nChecking a sample profile id used earlier');
  // grab first profile
  const { data: profiles, error: profErr } = await supabase.from('profiles').select('id,org_id,email,full_name').limit(5);
  if (profErr) {
    console.error('Error fetching profiles:', profErr.message);
  } else {
    console.log('Profiles (up to 5):', profiles);
  }

  // If we saw profiles, explicitly test whether the first profile's id exists and matches type
  if (profiles && profiles.length > 0) {
    const pid = profiles[0].id;
    console.log('\nChecking existence of profile id', pid);
    const { data: pSingle, error: pSingleErr } = await supabase.from('profiles').select('id').eq('id', pid).limit(1).maybeSingle();
    if (pSingleErr) console.error('Error checking profile existence:', pSingleErr.message);
    else console.log('Profile row:', pSingle);
  }

  process.exit(0);
}

main().catch(err=>{console.error(err); process.exit(1);});
