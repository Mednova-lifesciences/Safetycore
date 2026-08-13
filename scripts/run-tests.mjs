// ESM test runner using ts-node ESM loader
import 'ts-node/esm';

try {
  await import('../tests/signal_engine_tests.ts');
  if (process.env.SUPABASE_TEST_URL && process.env.SUPABASE_MANAGER_KEY && process.env.SUPABASE_USER_KEY) {
    await import('../tests/rls_tests.ts');
  } else {
    console.log('Skipping RLS tests (SUPABASE_TEST_URL / keys not set)');
  }
  console.log('All tests executed');
} catch (err) {
  console.error('Test run failed', err);
  process.exit(1);
}
