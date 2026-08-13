// Benchmark the detection service for N generated cases. Requires SUPABASE_SERVICE_ROLE_KEY and SUPABASE_URL in env.
if (process.env.DETECTION_FIXTURE_ALLOW !== 'true') {
  console.error('Benchmark disabled: set DETECTION_FIXTURE_ALLOW=true to run');
  process.exit(1);
}

const { createClient } = require('@supabase/supabase-js');
const { executeSignalDetectionRun } = require('../src/lib/signal-detection-service');

async function main() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY required');
    process.exit(1);
  }
  const supabase = createClient(url, key);

  const orgId = process.env.BENCH_ORG_ID || null;
  const sizes = [1000, 5000, 10000];
  for (const n of sizes) {
    console.log(`Generating ${n} cases (this may take a while)`);
    // Simple generator: create products and terms cycling
    const products = ['PROD-A','PROD-B','PROD-C','PROD-D','PROD-E'];
    const terms = ['HEADACHE','NAUSEA','RASH','FATIGUE','DIZZINESS'];
    const batch = [];
    for (let i=0;i<n;i++) {
      batch.push({ org_id: orgId, case_number: `BENCH-${n}-${i}`, product_name: products[i % products.length], meddra_term: terms[i % terms.length], received_date: new Date().toISOString().split('T')[0], status: 'Submitted' });
      if (batch.length >= 500) {
        await supabase.from('cases').insert(batch);
        batch.length = 0;
      }
    }
    if (batch.length) await supabase.from('cases').insert(batch);

    console.log('Running detection...');
    const cfg = {
      orgId,
      initiatedById: process.env.BENCH_USER_ID,
      methodology: 'PRR',
      methodologyVersion: '1.0',
      meddraDictionaryVersion: 'INTERNAL-DEMO',
      minimumCaseCountA: 3,
      minimumCellCount: 5,
      prThreshold: 'potential',
      analysisPeriodStart: new Date(new Date().setDate(new Date().getDate()-90)),
      analysisPeriodEnd: new Date(),
      caseStatusFilter: ['Submitted','Closed'],
    };
    const start = Date.now();
    const result = await executeSignalDetectionRun(cfg);
    const elapsed = Date.now() - start;
    console.log(`Completed run for ${n} cases: ${elapsed}ms — candidates: ${result.candidatesGenerated}`);
  }
}

main().catch((err)=>{console.error(err); process.exit(1);});
