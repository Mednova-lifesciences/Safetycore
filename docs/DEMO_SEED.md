**Demo seed migration**

Purpose: provide a deterministic synthetic dataset that reliably produces a PRR/ROR candidate for demo purposes.

Files added:

- `supabase/migrations/20260813161000_demo_seed.sql` — creates a demo organization, a manager profile, two products (`DemoDrug`, `OtherDrug`), and several cases including three `DemoDrug` + `Nausea` cases.

How to use (recommended in a test/dev Supabase project):

1. Apply migrations to your demo Supabase instance (use the Supabase CLI with appropriate credentials):

```bash
npx supabase db push --project-ref <your-project-ref>
```

2. (Optional) If you prefer to apply a single migration file manually, run its SQL in the Supabase SQL editor.

3. In the SafetyCore UI (logged in as a manager within the seeded org), open the `Signals` page and run a detection run using the default parameters (PRR method, last 90 days). The seeded dataset will produce at least one candidate for `DemoDrug / Nausea`.

4. Use the Candidate detail page to start review and confirm/refute via the server RPC. The server RPC will create `signals` and `signal_cases` entries and record audit/QMS events.

Notes and cautions:

- This migration inserts demo data into the database; do NOT apply it to a production database.
- The seeded `profiles` entry does not automatically map to an auth user. To use the seeded manager profile, either:
  - create a Supabase user with the seeded profile id (advanced), or
  - manually add your auth user to the seeded org via the Supabase SQL editor by inserting a profile with your `auth.uid()`.
