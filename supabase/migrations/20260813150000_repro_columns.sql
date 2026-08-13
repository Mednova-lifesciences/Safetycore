-- Add reproducibility JSON columns and calculation versioning
ALTER TABLE public.signal_detection_runs ADD COLUMN IF NOT EXISTS parameters jsonb DEFAULT '{}'::jsonb;
ALTER TABLE public.signal_detection_runs ADD COLUMN IF NOT EXISTS calculation_version text DEFAULT '1.0';

ALTER TABLE public.signal_candidates ADD COLUMN IF NOT EXISTS statistical_result jsonb DEFAULT '{}'::jsonb;

-- Backfill existing candidates with structured statistical_result where present
DO $$
BEGIN
  UPDATE public.signal_candidates
  SET statistical_result = jsonb_build_object(
    'prr', prr_value,
    'prr_ci_lower', prr_ci_lower,
    'prr_ci_upper', prr_ci_upper,
    'ror', ror_value,
    'ror_ci_lower', ror_ci_lower,
    'ror_ci_upper', ror_ci_upper,
    'expected_count', expected_count
  )
  WHERE statistical_result = '{}'::jsonb;
END$$;
