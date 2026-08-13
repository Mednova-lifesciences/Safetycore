-- Add review_status to signal_candidates to track Pending/Confirmed/Refuted
ALTER TABLE IF EXISTS public.signal_candidates
  ADD COLUMN IF NOT EXISTS review_status text DEFAULT 'Pending';

CREATE INDEX IF NOT EXISTS idx_signal_candidates_review_status ON public.signal_candidates(review_status);

-- Do not change existing meets_threshold semantics; review_status is the primary review lifecycle flag
GRANT SELECT (review_status), UPDATE (review_status) ON public.signal_candidates TO authenticated;
