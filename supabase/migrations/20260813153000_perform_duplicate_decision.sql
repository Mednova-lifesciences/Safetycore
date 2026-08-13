-- Server-side RPC to mark duplicate decisions atomically and auditable
CREATE OR REPLACE FUNCTION public.perform_duplicate_decision(
  p_master_case_id uuid,
  p_duplicate_case_id uuid,
  p_is_duplicate boolean,
  p_notes text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_org uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT public.is_manager() THEN RAISE EXCEPTION 'Manager role required'; END IF;

  SELECT org_id INTO v_org FROM public.cases WHERE id = p_duplicate_case_id;
  IF v_org IS NULL THEN RAISE EXCEPTION 'Duplicate case not found'; END IF;

  -- Update duplicate link and metadata
  UPDATE public.cases SET duplicate_of_case_id = CASE WHEN p_is_duplicate THEN p_master_case_id ELSE NULL END,
    duplicate_decision_by = v_uid,
    duplicate_decision_at = now(),
    duplicate_decision_notes = p_notes
  WHERE id = p_duplicate_case_id;

  INSERT INTO public.case_audit_events(org_id, case_id, entity, entity_id, action, actor_id, actor_name, metadata, created_at)
  VALUES (v_org, p_duplicate_case_id, 'duplicate_decision', p_duplicate_case_id, CASE WHEN p_is_duplicate THEN 'mark_as_duplicate' ELSE 'unmark_duplicate' END, v_uid, (SELECT full_name FROM public.profiles WHERE id = v_uid), jsonb_build_object('master_case_id', p_master_case_id, 'is_duplicate', p_is_duplicate, 'notes', p_notes), now());

  RETURN jsonb_build_object('status','ok','is_duplicate', p_is_duplicate);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.perform_duplicate_decision(uuid, uuid, boolean, text) TO authenticated;
