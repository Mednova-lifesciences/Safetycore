// Cross-platform test runner that registers ts-node and runs test entrypoints
try {
  // Use register with ESM support shim: load ts-node/register/transpile-only for common compatibility
  require('ts-node/register');
} catch (e) {
  console.error('ts-node not available, install dev dependencies');
  process.exit(1);
}

try {
  // Run signal engine tests via require (ts-node/register handles TS)
  require('../tests/signal_engine_tests.ts');
  if (process.env.SUPABASE_TEST_URL && process.env.SUPABASE_MANAGER_KEY && process.env.SUPABASE_USER_KEY) {
    require('../tests/rls_tests.ts');
  } else {
    console.log('Skipping RLS tests (SUPABASE_TEST_URL / keys not set)');
  }
  console.log('All tests executed');
} catch (err) {
  console.error('Test run failed', err);
  process.exit(1);
}
