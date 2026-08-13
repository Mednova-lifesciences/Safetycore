-- Add nullable converted_to_signal_id to signal_candidates (additive, safe)
ALTER TABLE IF EXISTS public.signal_candidates
  ADD COLUMN IF NOT EXISTS converted_to_signal_id uuid NULL;

-- Index for quick lookups
CREATE INDEX IF NOT EXISTS idx_signal_candidates_converted_to_signal_id ON public.signal_candidates(converted_to_signal_id);

-- Foreign key constraint (no cascade). Use a safe conditional to avoid unsupported IF NOT EXISTS on ADD CONSTRAINT
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_signal_candidates_converted_to_signal'
  ) THEN
    EXECUTE 'ALTER TABLE public.signal_candidates ADD CONSTRAINT fk_signal_candidates_converted_to_signal FOREIGN KEY (converted_to_signal_id) REFERENCES public.signals(id)';
  END IF;
END
$$;
