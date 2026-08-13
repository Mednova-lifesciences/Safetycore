-- Add signal metadata fields for investigation workspace
ALTER TABLE public.signals ADD COLUMN IF NOT EXISTS owner_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.signals ADD COLUMN IF NOT EXISTS next_review_at timestamptz;
ALTER TABLE public.signals ADD COLUMN IF NOT EXISTS assessment_notes text;
ALTER TABLE public.signals ADD COLUMN IF NOT EXISTS evidence_for jsonb DEFAULT '{}'::jsonb;
ALTER TABLE public.signals ADD COLUMN IF NOT EXISTS evidence_against jsonb DEFAULT '{}'::jsonb;
ALTER TABLE public.signals ADD COLUMN IF NOT EXISTS confounders jsonb DEFAULT '{}'::jsonb;
ALTER TABLE public.signals ADD COLUMN IF NOT EXISTS alternative_explanations jsonb DEFAULT '{}'::jsonb;

-- Ensure auditing permissions
GRANT SELECT, UPDATE ON public.signals TO authenticated;
