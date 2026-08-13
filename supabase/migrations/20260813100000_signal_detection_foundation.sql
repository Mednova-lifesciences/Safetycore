-- SIGNAL DETECTION IMPLEMENTATION MIGRATION 1
-- Purpose: Add signal detection runs table and supporting infrastructure
-- Date: 2026-08-13

-- signal_detection_runs: Immutable record of each detection analysis execution
CREATE TABLE IF NOT EXISTS public.signal_detection_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  
  -- Identification & execution
  run_id text NOT NULL,  -- e.g., SDR-2026-08-13-001
  run_date date NOT NULL DEFAULT CURRENT_DATE,
  initiated_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  initiated_at timestamptz NOT NULL DEFAULT now(),
  
  -- Configuration (frozen at run time for reproducibility)
  methodology text NOT NULL CHECK (methodology IN ('CLUSTERING', 'PRR', 'ROR')),
  methodology_version text NOT NULL DEFAULT '1.0',
  meddra_version text NOT NULL DEFAULT 'INTERNAL-DEMO',
  minimum_case_count int NOT NULL DEFAULT 3,
  minimum_cell_count int,  -- For PRR/ROR contingency table
  statistical_threshold text NOT NULL,  -- e.g., "PRR >= 2.0 AND ci_lower > 1.0 AND n >= 5"
  
  -- Analysis scope (frozen at run time)
  analysis_period_start date NOT NULL,
  analysis_period_end date NOT NULL,
  case_status_filter text,  -- 'Submitted,Closed' or null for all
  
  -- Results
  total_cases_available int NOT NULL DEFAULT 0,
  included_case_count int NOT NULL DEFAULT 0,
  excluded_case_count int NOT NULL DEFAULT 0,
  excluded_duplicate_count int DEFAULT 0,
  excluded_manual_count int DEFAULT 0,
  signals_detected int NOT NULL DEFAULT 0,
  
  -- Status & quality
  status text NOT NULL CHECK (status IN ('In Progress', 'Complete', 'Failed')) DEFAULT 'In Progress',
  error_message text,
  calculation_time_ms int,  -- Performance tracking
  
  -- Audit & review
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  review_notes text,
  
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, run_id)
);

CREATE TRIGGER signal_detection_runs_updated BEFORE UPDATE ON public.signal_detection_runs 
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX signal_runs_org_date_idx ON public.signal_detection_runs(org_id, created_at DESC);
CREATE INDEX signal_runs_run_id_idx ON public.signal_detection_runs(run_id);

GRANT SELECT, INSERT, UPDATE ON public.signal_detection_runs TO authenticated;
GRANT ALL ON public.signal_detection_runs TO service_role;
ALTER TABLE public.signal_detection_runs ENABLE ROW LEVEL SECURITY;

-- RLS: Only managers can create/update; all org members can view their own org's runs (except field associates)
CREATE POLICY "read signal detection runs" ON public.signal_detection_runs
  FOR SELECT TO authenticated
  USING (org_id = public.current_org() AND NOT public.has_role(auth.uid(), 'FIELD_ASSOCIATE'));

CREATE POLICY "manager creates runs" ON public.signal_detection_runs
  FOR INSERT TO authenticated
  WITH CHECK (org_id = public.current_org() AND public.is_manager());

CREATE POLICY "manager updates runs" ON public.signal_detection_runs
  FOR UPDATE TO authenticated
  USING (org_id = public.current_org() AND public.is_manager())
  WITH CHECK (org_id = public.current_org());

---

-- signal_candidates: Individual detection results (one per product-reaction pair per run)
CREATE TABLE IF NOT EXISTS public.signal_candidates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES public.signal_detection_runs(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  
  -- Product & Reaction identification
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  product_name text NOT NULL,
  meddra_term text NOT NULL,
  meddra_soc text,
  
  -- Observed data
  observed_count int NOT NULL,
  expected_count float,
  serious_count int DEFAULT 0,
  serious_percentage float,
  outcome_distribution jsonb,  -- {"Recovered": 5, "Fatal": 1, "Unknown": 2}
  
  -- Statistical results (method-agnostic; depends on methodology)
  calculation_method text NOT NULL,  -- 'PRR', 'ROR', 'CLUSTERING'
  prr_value float,
  prr_ci_lower float,
  prr_ci_upper float,
  ror_value float,
  ror_ci_lower float,
  ror_ci_upper float,
  ic_value float,
  
  -- Threshold decision
  meets_threshold boolean NOT NULL,
  threshold_metric text,  -- What rule determined meets_threshold
  
  -- Case traceability
  supporting_case_ids jsonb NOT NULL DEFAULT '[]',  -- ["case-uuid-1", "case-uuid-2", ...]
  case_count_in_period int,
  case_count_all_time int,
  
  -- Metadata
  analysis_period_start date,
  analysis_period_end date,
  is_recurrent boolean DEFAULT false,
  previous_signal_id uuid REFERENCES public.signals(id) ON DELETE SET NULL,
  
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER signal_candidates_updated BEFORE UPDATE ON public.signal_candidates 
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX sig_cand_run_idx ON public.signal_candidates(run_id);
CREATE INDEX sig_cand_product_term_idx ON public.signal_candidates(org_id, product_name, meddra_term, created_at DESC);
CREATE INDEX sig_cand_meets_threshold_idx ON public.signal_candidates(org_id, meets_threshold, created_at DESC);

GRANT SELECT, INSERT, UPDATE ON public.signal_candidates TO authenticated;
GRANT ALL ON public.signal_candidates TO service_role;
ALTER TABLE public.signal_candidates ENABLE ROW LEVEL SECURITY;

CREATE POLICY "read signal candidates" ON public.signal_candidates
  FOR SELECT TO authenticated
  USING (org_id = public.current_org() AND NOT public.has_role(auth.uid(), 'FIELD_ASSOCIATE'));

CREATE POLICY "manager inserts candidates" ON public.signal_candidates
  FOR INSERT TO authenticated
  WITH CHECK (org_id = public.current_org() AND public.is_manager());

---

-- signal_cases: Junction table linking signals to their supporting cases
-- Created when signal is confirmed, to maintain immutable record of which cases caused the signal
CREATE TABLE IF NOT EXISTS public.signal_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  signal_id uuid NOT NULL REFERENCES public.signals(id) ON DELETE CASCADE,
  case_id uuid NOT NULL REFERENCES public.cases(id) ON DELETE RESTRICT,  -- Prevent accidental case deletion
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  
  -- When & by whom this case was included in signal
  included_at timestamptz NOT NULL DEFAULT now(),
  included_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  
  -- Snapshot of case state at inclusion (for reproducibility)
  case_number_at_inclusion text,
  meddra_term_at_inclusion text,
  meddra_version_at_inclusion text,
  seriousness_at_inclusion text,
  outcome_at_inclusion text,
  
  -- Tracking
  is_supporting_case boolean NOT NULL DEFAULT true,  -- true = counted in signal, false = supplementary only
  
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX signal_cases_signal_idx ON public.signal_cases(signal_id);
CREATE INDEX signal_cases_case_idx ON public.signal_cases(case_id);
CREATE INDEX signal_cases_org_idx ON public.signal_cases(org_id);

GRANT SELECT, INSERT ON public.signal_cases TO authenticated;
GRANT ALL ON public.signal_cases TO service_role;
ALTER TABLE public.signal_cases ENABLE ROW LEVEL SECURITY;

CREATE POLICY "read signal_cases" ON public.signal_cases
  FOR SELECT TO authenticated
  USING (org_id = public.current_org());

CREATE POLICY "manager inserts signal_cases" ON public.signal_cases
  FOR INSERT TO authenticated
  WITH CHECK (org_id = public.current_org() AND public.is_manager());

---

-- Modifications to signals table: Add fields for reproducibility & methodology tracking
ALTER TABLE public.signals ADD COLUMN IF NOT EXISTS detected_by_run_id uuid REFERENCES public.signal_detection_runs(id) ON DELETE SET NULL;
ALTER TABLE public.signals ADD COLUMN IF NOT EXISTS methodology text;  -- 'PRR', 'ROR', etc
ALTER TABLE public.signals ADD COLUMN IF NOT EXISTS methodology_version text;
ALTER TABLE public.signals ADD COLUMN IF NOT EXISTS statistical_result jsonb;  -- Store full result
ALTER TABLE public.signals ADD COLUMN IF NOT EXISTS confidence_interval_lower float;
ALTER TABLE public.signals ADD COLUMN IF NOT EXISTS confidence_interval_upper float;
ALTER TABLE public.signals ADD COLUMN IF NOT EXISTS prr_value float;
ALTER TABLE public.signals ADD COLUMN IF NOT EXISTS ror_value float;
ALTER TABLE public.signals ADD COLUMN IF NOT EXISTS confirmed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.signals ADD COLUMN IF NOT EXISTS confirmed_at timestamptz;

-- Modifications to cases table: Add duplicate & exclusion tracking
ALTER TABLE public.cases ADD COLUMN IF NOT EXISTS duplicate_of_case_id uuid REFERENCES public.cases(id) ON DELETE SET NULL;
ALTER TABLE public.cases ADD COLUMN IF NOT EXISTS duplicate_decision_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.cases ADD COLUMN IF NOT EXISTS duplicate_decision_at timestamptz;
ALTER TABLE public.cases ADD COLUMN IF NOT EXISTS duplicate_decision_notes text;

ALTER TABLE public.cases ADD COLUMN IF NOT EXISTS is_excluded boolean DEFAULT false;
ALTER TABLE public.cases ADD COLUMN IF NOT EXISTS exclusion_reason text;
ALTER TABLE public.cases ADD COLUMN IF NOT EXISTS excluded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.cases ADD COLUMN IF NOT EXISTS excluded_at timestamptz;

-- Modifications to signal_reviews table: Add validation checklist & evidence fields
ALTER TABLE public.signal_reviews ADD COLUMN IF NOT EXISTS validation_checklist jsonb;  -- Store review form responses
ALTER TABLE public.signal_reviews ADD COLUMN IF NOT EXISTS causality_assessment text;
ALTER TABLE public.signal_reviews ADD COLUMN IF NOT EXISTS benefit_risk_summary text;
ALTER TABLE public.signal_reviews ADD COLUMN IF NOT EXISTS is_second_reviewer boolean DEFAULT false;

---

-- Index for duplicate detection queries
CREATE INDEX IF NOT EXISTS cases_duplicate_candidate_idx ON public.cases(
  org_id, 
  product_name, 
  COALESCE(meddra_term, ''), 
  COALESCE(patient_initials, ''),
  COALESCE(patient_age, 0)
) WHERE duplicate_of_case_id IS NULL AND is_excluded = false;

-- Index for signal detection queries
CREATE INDEX IF NOT EXISTS cases_signal_detection_idx ON public.cases(
  org_id,
  product_name,
  meddra_term,
  received_date DESC
) WHERE duplicate_of_case_id IS NULL AND is_excluded = false AND status IN ('Submitted', 'Closed');

---

-- Audit trail for signal-related changes
-- (Uses existing case_audit_events table with entity_type filtering)
-- No new audit table needed; will use logAudit() with entity='signal'

-- Initialization: Make run_id auto-generating unique within org
-- This will be handled in application code via a sequence or timestamp-based generation
