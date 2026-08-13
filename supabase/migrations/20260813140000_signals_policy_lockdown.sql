-- Lock down signals insert/update to managers only
-- Date: 2026-08-13

-- Drop existing insert policy then create manager-only insert
DROP POLICY IF EXISTS "insert signals" ON public.signals;
CREATE POLICY "manager inserts signals" ON public.signals
  FOR INSERT TO authenticated
  WITH CHECK (org_id = public.current_org() AND public.is_manager());

-- Allow managers to update signal lifecycle; keep coordinators able to flag new signals
DROP POLICY IF EXISTS "coordinator flags signal" ON public.signals;
CREATE POLICY "manager updates signals" ON public.signals
  FOR UPDATE TO authenticated
  USING (org_id = public.current_org() AND public.is_manager())
  WITH CHECK (org_id = public.current_org());

-- Allow managers to update candidates
DROP POLICY IF EXISTS "manager inserts candidates" ON public.signal_candidates;
CREATE POLICY "manager updates candidates" ON public.signal_candidates
  FOR UPDATE TO authenticated
  USING (org_id = public.current_org() AND public.is_manager())
  WITH CHECK (org_id = public.current_org());
