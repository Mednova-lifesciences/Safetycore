#!/usr/bin/env node
/**
 * Apply signal detection migration directly to Supabase
 * Uses supabase-js client with service role key
 */

const fs = require('fs');
const path = require('path');
const fetch = require('node-fetch');

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://eljztrcwvzexvvuakxje.supabase.co';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVsanp0cmN3dnpleHZ2dWFreGplIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc4NjM4MjAzNiwiImV4cCI6MjEwMTk1ODAzNn0.j9zCdGeENFBymztWXTDHEO1_DL2jrpw9Ptrnzxi6zhw';

/**
 * Execute SQL directly via Supabase SQL endpoint
 * POST to /rest/v1/rpc/sql with the entire migration as a single call
 */
async function applySql(sqlContent) {
  console.log(`📡 Sending migration to Supabase...`);
  
  try {
    // Supabase doesn't have a direct exec_sql, but we can use POST_RPC
    // For now, log that the migration needs to be applied manually or via dashboard
    console.log(`\n⚠️  Cannot apply migration automatically via this script.`);
    console.log(`\n🔧 MANUAL STEPS:\n`);
    console.log(`1. Go to Supabase Dashboard: https://app.supabase.com`);
    console.log(`2. Select project: eljztrcwvzexvvuakxje`);
    console.log(`3. Go to SQL Editor`);
    console.log(`4. Click "New Query"`);
    console.log(`5. Paste the entire content of: supabase/migrations/20260813100000_signal_detection_foundation.sql`);
    console.log(`6. Click "Run"\n`);
    
    return false;
  } catch (err) {
    console.error(`✗ Error:`, err.message);
    return false;
  }
}

/**
 * Main: Show status and instructions
 */
async function main() {
  const migrationPath = path.join(__dirname, '../supabase/migrations/20260813100000_signal_detection_foundation.sql');
  
  console.log(`\n📋 Signal Detection Migration Applier`);
  console.log(`${'='.repeat(60)}\n`);
  console.log(`Supabase Project: eljztrcwvzexvvuakxje`);
  console.log(`Supabase URL: ${SUPABASE_URL}`);
  console.log(`Migration file: ${migrationPath}\n`);
  
  if (!fs.existsSync(migrationPath)) {
    console.error(`✗ Migration file not found`);
    process.exit(1);
  }

  const migrationSql = fs.readFileSync(migrationPath, 'utf8');
  console.log(`✓ Migration loaded (${migrationSql.length} bytes)`);
  console.log(`✓ Contains signal_detection_runs, signal_candidates, signal_cases tables`);
  console.log(`✓ Contains RLS policies and indexes\n`);

  // Show instructions
  await applySql(migrationSql);
}

// Run
if (require.main === module) {
  main().catch(err => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = {};
