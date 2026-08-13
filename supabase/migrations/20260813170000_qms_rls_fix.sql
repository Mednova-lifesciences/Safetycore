-- Fix RLS for QMS entries: allow org members to insert and allow field associates to read their own entries
-- Date: 2026-08-13

-- Allow any org member to insert their own QMS entries (actor_id must equal auth.uid())
DROP POLICY IF EXISTS "insert qms" ON public.qms_entries;
CREATE POLICY "insert qms" ON public.qms_entries
  FOR INSERT TO authenticated
  WITH CHECK (org_id = public.current_org() AND actor_id = auth.uid());

-- Allow org members to read QMS entries; allow FIELD_ASSOCIATE to see entries they created
DROP POLICY IF EXISTS "read qms" ON public.qms_entries;
CREATE POLICY "read qms" ON public.qms_entries
  FOR SELECT TO authenticated
  USING (
    org_id = public.current_org() AND (
      NOT public.has_role(auth.uid(), 'FIELD_ASSOCIATE') OR actor_id = auth.uid()
    )
  );
