-- DEMO SEED: deterministic dataset to produce a reproducible detection candidate
-- Safe to commit. Apply in a test/demo Supabase project only.

DO $$
DECLARE
  v_org uuid := gen_random_uuid();
  v_mgr uuid := gen_random_uuid();
  v_prod uuid := gen_random_uuid();
  v_prod2 uuid := gen_random_uuid();
  v_prod3 uuid := gen_random_uuid();
  v_prod4 uuid := gen_random_uuid();
  v_prod5 uuid := gen_random_uuid();
  v_prod6 uuid := gen_random_uuid();
  v_prod7 uuid := gen_random_uuid();
  v_now date := '2026-08-13';
BEGIN
  -- Organization and manager profile
  INSERT INTO public.organizations(id, name) VALUES (v_org, 'Demo Organization');
  INSERT INTO public.profiles(id, org_id, full_name, email) VALUES (v_mgr, v_org, 'Demo Manager', 'manager@example.com');
  INSERT INTO public.user_roles(user_id, role) VALUES (v_mgr, 'PV_MANAGER');

  -- Products
  INSERT INTO public.products(id, org_id, name) VALUES (v_prod, v_org, 'DemoDrug'), (v_prod2, v_org, 'OtherDrug');

  -- Additional demo products to produce more detection candidates
  INSERT INTO public.products(id, org_id, name) VALUES
    (v_prod3, v_org, 'DemoDrug-Plus'),
    (v_prod4, v_org, 'TestDrug'),
    (v_prod5, v_org, 'ToyDrug'),
    (v_prod6, v_org, 'NovelCompound'),
    (v_prod7, v_org, 'SampleThera');

  -- Create 5 more candidate-producing clusters (3 supporting cases each)
  -- Cluster 1: DemoDrug-Plus + Dizziness
  INSERT INTO public.cases (id, org_id, case_number, status, product_id, product_name, meddra_term, meddra_soc, created_by, received_date, due_date, created_at)
  VALUES
    (gen_random_uuid(), v_org, concat('NG-ICSR-2026-', nextval('public.case_seq')), 'Submitted', v_prod3, 'DemoDrug-Plus', 'Dizziness', 'Nervous system disorders', v_mgr, '2026-07-20', '2026-08-20', now()),
    (gen_random_uuid(), v_org, concat('NG-ICSR-2026-', nextval('public.case_seq')), 'Submitted', v_prod3, 'DemoDrug-Plus', 'Dizziness', 'Nervous system disorders', v_mgr, '2026-07-21', '2026-08-21', now()),
    (gen_random_uuid(), v_org, concat('NG-ICSR-2026-', nextval('public.case_seq')), 'Submitted', v_prod3, 'DemoDrug-Plus', 'Dizziness', 'Nervous system disorders', v_mgr, '2026-07-22', '2026-08-22', now());

  -- Cluster 2: TestDrug + Vomiting
  INSERT INTO public.cases (id, org_id, case_number, status, product_id, product_name, meddra_term, meddra_soc, created_by, received_date, due_date, created_at)
  VALUES
    (gen_random_uuid(), v_org, concat('NG-ICSR-2026-', nextval('public.case_seq')), 'Submitted', v_prod4, 'TestDrug', 'Vomiting', 'Gastrointestinal disorders', v_mgr, '2026-06-10', '2026-07-10', now()),
    (gen_random_uuid(), v_org, concat('NG-ICSR-2026-', nextval('public.case_seq')), 'Submitted', v_prod4, 'TestDrug', 'Vomiting', 'Gastrointestinal disorders', v_mgr, '2026-06-11', '2026-07-11', now()),
    (gen_random_uuid(), v_org, concat('NG-ICSR-2026-', nextval('public.case_seq')), 'Submitted', v_prod4, 'TestDrug', 'Vomiting', 'Gastrointestinal disorders', v_mgr, '2026-06-12', '2026-07-12', now());

  -- Cluster 3: ToyDrug + Rash
  INSERT INTO public.cases (id, org_id, case_number, status, product_id, product_name, meddra_term, meddra_soc, created_by, received_date, due_date, created_at)
  VALUES
    (gen_random_uuid(), v_org, concat('NG-ICSR-2026-', nextval('public.case_seq')), 'Submitted', v_prod5, 'ToyDrug', 'Rash', 'Skin and subcutaneous tissue disorders', v_mgr, '2026-05-01', '2026-06-01', now()),
    (gen_random_uuid(), v_org, concat('NG-ICSR-2026-', nextval('public.case_seq')), 'Submitted', v_prod5, 'ToyDrug', 'Rash', 'Skin and subcutaneous tissue disorders', v_mgr, '2026-05-02', '2026-06-02', now()),
    (gen_random_uuid(), v_org, concat('NG-ICSR-2026-', nextval('public.case_seq')), 'Submitted', v_prod5, 'ToyDrug', 'Rash', 'Skin and subcutaneous tissue disorders', v_mgr, '2026-05-03', '2026-06-03', now());

  -- Cluster 4: NovelCompound + HEADACHE-TEST (mirror existing test term)
  INSERT INTO public.cases (id, org_id, case_number, status, product_id, product_name, meddra_term, meddra_soc, created_by, received_date, due_date, created_at)
  VALUES
    (gen_random_uuid(), v_org, concat('NG-ICSR-2026-', nextval('public.case_seq')), 'Submitted', v_prod6, 'NovelCompound', 'HEADACHE-TEST', 'Nervous system disorders', v_mgr, '2026-07-01', '2026-08-01', now()),
    (gen_random_uuid(), v_org, concat('NG-ICSR-2026-', nextval('public.case_seq')), 'Submitted', v_prod6, 'NovelCompound', 'HEADACHE-TEST', 'Nervous system disorders', v_mgr, '2026-07-02', '2026-08-02', now()),
    (gen_random_uuid(), v_org, concat('NG-ICSR-2026-', nextval('public.case_seq')), 'Submitted', v_prod6, 'NovelCompound', 'HEADACHE-TEST', 'Nervous system disorders', v_mgr, '2026-07-03', '2026-08-03', now());

  -- Cluster 5: SampleThera + Fatigue
  INSERT INTO public.cases (id, org_id, case_number, status, product_id, product_name, meddra_term, meddra_soc, created_by, received_date, due_date, created_at)
  VALUES
    (gen_random_uuid(), v_org, concat('NG-ICSR-2026-', nextval('public.case_seq')), 'Submitted', v_prod7, 'SampleThera', 'Fatigue', 'General disorders', v_mgr, '2026-06-20', '2026-07-20', now()),
    (gen_random_uuid(), v_org, concat('NG-ICSR-2026-', nextval('public.case_seq')), 'Submitted', v_prod7, 'SampleThera', 'Fatigue', 'General disorders', v_mgr, '2026-06-21', '2026-07-21', now()),
    (gen_random_uuid(), v_org, concat('NG-ICSR-2026-', nextval('public.case_seq')), 'Submitted', v_prod7, 'SampleThera', 'Fatigue', 'General disorders', v_mgr, '2026-06-22', '2026-07-22', now());

  -- Three supporting cases: DemoDrug + Nausea (will form A=3)
  INSERT INTO public.cases (id, org_id, case_number, status, product_id, product_name, meddra_term, meddra_soc, created_by, received_date, due_date, created_at)
  VALUES
    (gen_random_uuid(), v_org, concat('NG-ICSR-2026-', nextval('public.case_seq')), 'Submitted', v_prod, 'DemoDrug', 'Nausea', 'Gastrointestinal disorders', v_mgr, '2026-08-01', '2026-09-01', now()),
    (gen_random_uuid(), v_org, concat('NG-ICSR-2026-', nextval('public.case_seq')), 'Submitted', v_prod, 'DemoDrug', 'Nausea', 'Gastrointestinal disorders', v_mgr, '2026-08-02', '2026-09-01', now()),
    (gen_random_uuid(), v_org, concat('NG-ICSR-2026-', nextval('public.case_seq')), 'Submitted', v_prod, 'DemoDrug', 'Nausea', 'Gastrointestinal disorders', v_mgr, '2026-08-03', '2026-09-02', now());

  -- A small number of control cases (OtherDrug + Nausea and other events)
  INSERT INTO public.cases (id, org_id, case_number, status, product_id, product_name, meddra_term, meddra_soc, created_by, received_date, due_date, created_at)
  VALUES
    (gen_random_uuid(), v_org, concat('NG-ICSR-2026-', nextval('public.case_seq')), 'Submitted', v_prod2, 'OtherDrug', 'Nausea', 'Gastrointestinal disorders', v_mgr, '2026-08-04', '2026-09-03', now()),
    (gen_random_uuid(), v_org, concat('NG-ICSR-2026-', nextval('public.case_seq')), 'Submitted', v_prod2, 'OtherDrug', 'Headache', 'Nervous system disorders', v_mgr, '2026-08-05', '2026-09-04', now());

  -- Add filler DemoDrug cases with different reactions to create B (drug without reaction)
  FOR i IN 1..10 LOOP
    INSERT INTO public.cases (id, org_id, case_number, status, product_id, product_name, meddra_term, meddra_soc, created_by, received_date, due_date, created_at)
    VALUES (gen_random_uuid(), v_org, concat('NG-ICSR-2026-', nextval('public.case_seq')), 'Submitted', v_prod, 'DemoDrug', 'Headache', 'Nervous system disorders', v_mgr, '2026-08-06', '2026-09-05', now());
  END LOOP;

  -- Optional: insert a small number of unrelated cases for D
  FOR i IN 1..5 LOOP
    INSERT INTO public.cases (id, org_id, case_number, status, product_id, product_name, meddra_term, meddra_soc, created_by, received_date, due_date, created_at)
    VALUES (gen_random_uuid(), v_org, concat('NG-ICSR-2026-', nextval('public.case_seq')), 'Submitted', v_prod2, 'OtherDrug', 'Fatigue', 'General disorders', v_mgr, '2026-08-07', '2026-09-06', now());
  END LOOP;

END$$;

-- Notes:
-- - This migration creates a deterministic demo dataset that will reliably produce a candidate
--   for product 'DemoDrug' with reaction 'Nausea' when running the default PRR detection
--   (minimumCaseCountA=3). Apply this migration in a test/demo Supabase project only.
