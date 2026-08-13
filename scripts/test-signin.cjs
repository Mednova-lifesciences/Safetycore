require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY;

if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_PUBLISHABLE_KEY in environment');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

async function test(email, password) {
  console.log('Signing in', email);
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    console.error('Sign-in error', error);
    return;
  }
  console.log('Signed in, user id:', data.user?.id);
}

(async () => {
  await test('demo.manager@example.com', 'DemoPass123!');
  await test('demo.coordinator@example.com', 'DemoPass123!');
  await test('demo.field@example.com', 'DemoPass123!');
})();
