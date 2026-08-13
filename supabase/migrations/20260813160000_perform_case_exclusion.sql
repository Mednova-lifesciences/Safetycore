-- Server-side RPC to mark/unmark case exclusion and record audit
CREATE OR REPLACE FUNCTION public.perform_case_exclusion(
  p_case_id uuid,
  p_exclude boolean,
  p_reason text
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

  SELECT org_id INTO v_org FROM public.cases WHERE id = p_case_id;
  IF v_org IS NULL THEN RAISE EXCEPTION 'Case not found'; END IF;

  UPDATE public.cases SET is_excluded = p_exclude, exclusion_reason = CASE WHEN p_exclude THEN p_reason ELSE NULL END, excluded_by = CASE WHEN p_exclude THEN v_uid ELSE NULL END, excluded_at = CASE WHEN p_exclude THEN now() ELSE NULL END WHERE id = p_case_id;

  INSERT INTO public.case_audit_events(org_id, case_id, entity, entity_id, action, actor_id, actor_name, metadata, created_at)
  VALUES (v_org, p_case_id, 'case_exclusion', p_case_id, CASE WHEN p_exclude THEN 'exclude_case' ELSE 'include_case' END, v_uid, (SELECT full_name FROM public.profiles WHERE id = v_uid), jsonb_build_object('reason', p_reason), now());

  RETURN jsonb_build_object('status','ok','is_excluded', p_exclude);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.perform_case_exclusion(uuid, boolean, text) TO authenticated;
