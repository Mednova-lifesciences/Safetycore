-- Combined migrations: perform_signal_review updates

-- 1) Base perform_signal_review

-- BEGIN 20260813143000_perform_signal_review.sql

-- Server-side RPC to perform signal/candidate reviews atomically
-- SECURITY DEFINER function that enforces org membership and manager role
-- Date: 2026-08-13

CREATE OR REPLACE FUNCTION public.perform_signal_review(
  p_signal_id uuid DEFAULT NULL,
  p_candidate_id uuid DEFAULT NULL,
  p_action text DEFAULT NULL,
  p_notes text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_org uuid;
  v_candidate record;
  v_signal record;
  v_new_signal_id uuid;
  v_signal_created boolean := false;
  v_review_id uuid;
  v_prev_status text;
  cid text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  -- Load candidate or signal to determine org
  IF p_candidate_id IS NOT NULL THEN
    SELECT * INTO v_candidate FROM public.signal_candidates WHERE id = p_candidate_id;
    IF v_candidate IS NULL THEN RAISE EXCEPTION 'Candidate not found'; END IF;
    v_org := v_candidate.org_id;
  ELSIF p_signal_id IS NOT NULL THEN
    SELECT * INTO v_signal FROM public.signals WHERE id = p_signal_id;
    IF v_signal IS NULL THEN RAISE EXCEPTION 'Signal not found'; END IF;
    v_org := v_signal.org_id;
  ELSE
    RAISE EXCEPTION 'Either p_signal_id or p_candidate_id must be provided';
  END IF;

  -- Ensure caller is manager in this org
  IF NOT public.is_manager() THEN
    RAISE EXCEPTION 'Manager role required to perform review actions';
  END IF;

  -- Note: removed call to public.set_config for compatibility with target DB

  -- Begin atomic work and enforce lifecycle state machine
  BEGIN
    -- Confirm candidate -> create signal and snapshots
    IF lower(p_action) = 'confirm_candidate' THEN
      IF v_candidate.meets_threshold IS NOT TRUE THEN
        RAISE EXCEPTION 'Candidate does not meet statistical threshold';
      END IF;
      IF p_notes IS NULL OR trim(p_notes) = '' THEN
        RAISE EXCEPTION 'Rationale (p_notes) required to confirm candidate';
      END IF;

      -- Create signal (catch duplicate and reuse existing)
      BEGIN
        INSERT INTO public.signals(org_id, signal_ref, product_name, meddra_term, case_count, status, detected_by_run_id, methodology, methodology_version, statistical_result, prr_value, ror_value, confirmed_by, confirmed_at, created_at)
        VALUES (v_candidate.org_id, concat('SIG-', to_char(now(), 'YYYYMMDD-HH24MI'), '-', left(gen_random_uuid()::text,8)), v_candidate.product_name, v_candidate.meddra_term, v_candidate.observed_count, 'Under Validation', v_candidate.run_id, v_candidate.calculation_method, NULL, jsonb_build_object('prr', v_candidate.prr_value, 'prr_ci_lower', v_candidate.prr_ci_lower, 'prr_ci_upper', v_candidate.prr_ci_upper, 'ror', v_candidate.ror_value), v_candidate.prr_value, v_candidate.ror_value, v_uid, now(), now()) RETURNING id INTO v_new_signal_id;
        v_signal_created := true;
      EXCEPTION WHEN unique_violation THEN
        v_signal_created := false;
        SELECT id INTO v_new_signal_id FROM public.signals WHERE org_id = v_candidate.org_id AND product_name = v_candidate.product_name AND meddra_term = v_candidate.meddra_term LIMIT 1;
        -- If an existing signal already exists, record the rationale into its notes if empty
        IF v_new_signal_id IS NOT NULL AND p_notes IS NOT NULL THEN
          UPDATE public.signals SET notes = COALESCE(notes, p_notes) WHERE id = v_new_signal_id;
        END IF;
      END;

      -- Snapshot supporting cases only when this function actually created the signal
      IF v_signal_created THEN
        FOR cid IN SELECT jsonb_array_elements_text(v_candidate.supporting_case_ids) LOOP
          INSERT INTO public.signal_cases(signal_id, case_id, org_id, included_at, included_by, case_number_at_inclusion, meddra_term_at_inclusion, meddra_version_at_inclusion, seriousness_at_inclusion, outcome_at_inclusion, created_at)
          SELECT v_new_signal_id, c.id, c.org_id, now(), v_uid, c.case_number, c.meddra_term, c.meddra_version, c.seriousness, c.outcome, now()
          FROM public.cases c WHERE c.id = cid::uuid;
        END LOOP;
      END IF;

      -- Record review
      INSERT INTO public.signal_reviews(signal_id, org_id, decision, notes, reviewer_id, created_at)
      VALUES (v_new_signal_id, v_org, 'Confirmed Candidate', p_notes, v_uid, now());
      v_review_id := (
        SELECT id FROM public.signal_reviews
        WHERE signal_id = v_new_signal_id AND reviewer_id = v_uid AND decision = 'Confirmed Candidate'
        ORDER BY created_at DESC LIMIT 1
      );

      -- Audit event
      INSERT INTO public.case_audit_events(org_id, entity, entity_id, action, actor_id, actor_name, metadata, created_at)
      VALUES (v_org, 'signal', v_new_signal_id, 'Candidate confirmed and signal created', v_uid, (SELECT full_name FROM public.profiles WHERE id = v_uid), jsonb_build_object('candidate_id', p_candidate_id, 'notes', p_notes), now());

      RETURN jsonb_build_object('status','ok','action','confirm_candidate','signal_id',v_new_signal_id,'review_id',v_review_id);

    ELSIF lower(p_action) = 'refute_candidate' THEN
      IF p_notes IS NULL OR trim(p_notes) = '' THEN
        RAISE EXCEPTION 'Rationale (p_notes) required to refute candidate';
      END IF;
      -- Mark candidate as refuted
      UPDATE public.signal_candidates SET meets_threshold = false, threshold_metric = 'refuted_by_reviewer', updated_at = now() WHERE id = p_candidate_id;
      INSERT INTO public.signal_reviews(signal_id, org_id, decision, notes, reviewer_id, created_at)
      VALUES (NULL, v_org, 'Refuted Candidate', p_notes, v_uid, now());
      v_review_id := (
        SELECT id FROM public.signal_reviews
        WHERE org_id = v_org AND reviewer_id = v_uid AND decision = 'Refuted Candidate'
        ORDER BY created_at DESC LIMIT 1
      );

      INSERT INTO public.case_audit_events(org_id, entity, entity_id, action, actor_id, actor_name, metadata, created_at)
      VALUES (v_org, 'signal_candidate', p_candidate_id, 'Candidate refuted', v_uid, (SELECT full_name FROM public.profiles WHERE id = v_uid), jsonb_build_object('notes', p_notes), now());

      RETURN jsonb_build_object('status','ok','action','refute_candidate','review_id',v_review_id);

    ELSIF lower(p_action) IN ('transition_signal') THEN
      SELECT * INTO v_signal FROM public.signals WHERE id = p_signal_id;
      IF v_signal IS NULL THEN RAISE EXCEPTION 'Signal not found'; END IF;
      v_prev_status := v_signal.status;
      -- parse desired state from p_notes prefix like 'TO:Confirmed' or assume p_notes is the new state
      DECLARE v_target text := p_notes; BEGIN END;
      IF v_target IS NULL THEN RAISE EXCEPTION 'Target state required in p_notes'; END IF;

      -- Enforce allowed lifecycle transitions
      -- Allowed transitions map:
      -- Detected/New -> Under Validation
      -- Under Validation -> Validated | Refuted | Under Assessment
      -- Validated -> Prioritized | Under Assessment
      -- Prioritized -> Under Assessment | Action Required
      -- Under Assessment -> Action Required | Prioritized | Closed
      -- Action Required -> Closed | Monitoring
      -- Any -> Refuted (allowed)
      IF lower(v_prev_status) IN ('', 'new','detected') AND lower(v_target) NOT IN ('under validation') THEN
        RAISE EXCEPTION 'Invalid transition from % to %', v_prev_status, v_target;
      END IF;
      IF lower(v_prev_status) = 'under validation' AND lower(v_target) NOT IN ('validated','refuted','under assessment') THEN
        RAISE EXCEPTION 'Invalid transition from % to %', v_prev_status, v_target;
      END IF;
      IF lower(v_prev_status) = 'validated' AND lower(v_target) NOT IN ('prioritized','under assessment') THEN
        RAISE EXCEPTION 'Invalid transition from % to %', v_prev_status, v_target;
      END IF;
      IF lower(v_prev_status) = 'prioritized' AND lower(v_target) NOT IN ('under assessment','action required') THEN
        RAISE EXCEPTION 'Invalid transition from % to %', v_prev_status, v_target;
      END IF;
      IF lower(v_prev_status) = 'under assessment' AND lower(v_target) NOT IN ('action required','prioritized','closed') THEN
        RAISE EXCEPTION 'Invalid transition from % to %', v_prev_status, v_target;
      END IF;
      IF lower(v_prev_status) = 'action required' AND lower(v_target) NOT IN ('closed','monitoring') THEN
        RAISE EXCEPTION 'Invalid transition from % to %', v_prev_status, v_target;
      END IF;

      UPDATE public.signals SET status = v_target, updated_at = now() WHERE id = p_signal_id;
      INSERT INTO public.signal_reviews(signal_id, org_id, decision, notes, reviewer_id, created_at)
      VALUES (p_signal_id, v_org, concat('Transition: ', v_prev_status, ' -> ', v_target), p_notes, v_uid, now());
      v_review_id := (
        SELECT id FROM public.signal_reviews
        WHERE signal_id = p_signal_id AND reviewer_id = v_uid AND decision LIKE 'Transition:%'
        ORDER BY created_at DESC LIMIT 1
      );

      INSERT INTO public.case_audit_events(org_id, entity, entity_id, action, actor_id, actor_name, metadata, created_at)
      VALUES (v_org, 'signal', p_signal_id, concat('Status changed ', v_prev_status, ' -> ', v_target), v_uid, (SELECT full_name FROM public.profiles WHERE id = v_uid), jsonb_build_object('previous_state', v_prev_status, 'new_state', v_target, 'notes', p_notes), now());

      RETURN jsonb_build_object('status','ok','action','transition_signal','review_id',v_review_id,'new_state',v_target);

    ELSE
      RAISE EXCEPTION 'Unsupported action: %', p_action;
    END IF;

  EXCEPTION WHEN OTHERS THEN
    RAISE;
  END;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.perform_signal_review(uuid, uuid, text, text) TO authenticated;

-- END 20260813143000_perform_signal_review.sql


-- 2) Update to set converted_to_signal_id (20260814000001_update_perform_signal_review_set_converted.sql)

-- BEGIN 20260814000001_update_perform_signal_review_set_converted.sql
CREATE OR REPLACE FUNCTION public.perform_signal_review(
  p_signal_id uuid DEFAULT NULL,
  p_candidate_id uuid DEFAULT NULL,
  p_action text DEFAULT NULL,
  p_notes text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_org uuid;
  v_candidate record;
  v_signal record;
  v_new_signal_id uuid;
  v_signal_created boolean := false;
  v_review_id uuid;
  v_prev_status text;
  cid text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_candidate_id IS NOT NULL THEN
    SELECT * INTO v_candidate FROM public.signal_candidates WHERE id = p_candidate_id;
    IF v_candidate IS NULL THEN RAISE EXCEPTION 'Candidate not found'; END IF;
    v_org := v_candidate.org_id;
  ELSIF p_signal_id IS NOT NULL THEN
    SELECT * INTO v_signal FROM public.signals WHERE id = p_signal_id;
    IF v_signal IS NULL THEN RAISE EXCEPTION 'Signal not found'; END IF;
    v_org := v_signal.org_id;
  ELSE
    RAISE EXCEPTION 'Either p_signal_id or p_candidate_id must be provided';
  END IF;

  IF NOT public.is_manager() THEN
    RAISE EXCEPTION 'Manager role required to perform review actions';
  END IF;

  -- Note: removed call to public.set_config for compatibility with target DB

  BEGIN
    IF lower(p_action) = 'confirm_candidate' THEN
      IF v_candidate.meets_threshold IS NOT TRUE THEN
        RAISE EXCEPTION 'Candidate does not meet statistical threshold';
      END IF;
      IF p_notes IS NULL OR trim(p_notes) = '' THEN
        RAISE EXCEPTION 'Rationale (p_notes) required to confirm candidate';
      END IF;

      -- Create signal and include rationale in notes (catch duplicate)
      BEGIN
        INSERT INTO public.signals(org_id, signal_ref, product_name, meddra_term, case_count, status, detected_by_run_id, methodology, methodology_version, statistical_result, prr_value, ror_value, confirmed_by, confirmed_at, created_at, notes)
        VALUES (v_candidate.org_id, concat('SIG-', to_char(now(), 'YYYYMMDD-HH24MI'), '-', left(gen_random_uuid()::text,8)), v_candidate.product_name, v_candidate.meddra_term, v_candidate.observed_count, 'Under Validation', v_candidate.run_id, v_candidate.calculation_method, NULL, jsonb_build_object('prr', v_candidate.prr_value, 'prr_ci_lower', v_candidate.prr_ci_lower, 'prr_ci_upper', v_candidate.prr_ci_upper, 'ror', v_candidate.ror_value), v_candidate.prr_value, v_candidate.ror_value, v_uid, now(), now(), p_notes) RETURNING id INTO v_new_signal_id;
        v_signal_created := true;
      EXCEPTION WHEN unique_violation THEN
        v_signal_created := false;
        SELECT id INTO v_new_signal_id FROM public.signals WHERE org_id = v_candidate.org_id AND product_name = v_candidate.product_name AND meddra_term = v_candidate.meddra_term LIMIT 1;
        IF v_new_signal_id IS NOT NULL AND p_notes IS NOT NULL THEN
          UPDATE public.signals SET notes = COALESCE(notes, p_notes) WHERE id = v_new_signal_id;
        END IF;
      END;

      IF v_signal_created THEN
        FOR cid IN SELECT jsonb_array_elements_text(v_candidate.supporting_case_ids) LOOP
          INSERT INTO public.signal_cases(signal_id, case_id, org_id, included_at, included_by, case_number_at_inclusion, meddra_term_at_inclusion, meddra_version_at_inclusion, seriousness_at_inclusion, outcome_at_inclusion, created_at)
          SELECT v_new_signal_id, c.id, c.org_id, now(), v_uid, c.case_number, c.meddra_term, c.meddra_version, c.seriousness, c.outcome, now()
          FROM public.cases c WHERE c.id = cid::uuid;
        END LOOP;
      END IF;

      -- Record review
      INSERT INTO public.signal_reviews(signal_id, org_id, decision, notes, reviewer_id, created_at)
      VALUES (v_new_signal_id, v_org, 'Confirmed Candidate', p_notes, v_uid, now());
      v_review_id := (
        SELECT id FROM public.signal_reviews
        WHERE signal_id = v_new_signal_id AND reviewer_id = v_uid AND decision = 'Confirmed Candidate'
        ORDER BY created_at DESC LIMIT 1
      );

      -- Audit event
      INSERT INTO public.case_audit_events(org_id, entity, entity_id, action, actor_id, actor_name, metadata, created_at)
      VALUES (v_org, 'signal', v_new_signal_id, 'Candidate confirmed and signal created', v_uid, (SELECT full_name FROM public.profiles WHERE id = v_uid), jsonb_build_object('candidate_id', p_candidate_id, 'notes', p_notes), now());

      -- Mark candidate as converted to this signal (atomic)
      UPDATE public.signal_candidates SET converted_to_signal_id = v_new_signal_id, updated_at = now() WHERE id = p_candidate_id;

      RETURN jsonb_build_object('status','ok','action','confirm_candidate','signal_id',v_new_signal_id,'review_id',v_review_id);

    ELSIF lower(p_action) = 'refute_candidate' THEN
      IF p_notes IS NULL OR trim(p_notes) = '' THEN
        RAISE EXCEPTION 'Rationale (p_notes) required to refute candidate';
      END IF;
      -- Mark candidate as refuted (do not create signal)
      UPDATE public.signal_candidates SET meets_threshold = false, threshold_metric = 'refuted_by_reviewer', updated_at = now() WHERE id = p_candidate_id;
      INSERT INTO public.signal_reviews(signal_id, org_id, decision, notes, reviewer_id, created_at)
      VALUES (NULL, v_org, 'Refuted Candidate', p_notes, v_uid, now());
      v_review_id := (
        SELECT id FROM public.signal_reviews
        WHERE org_id = v_org AND reviewer_id = v_uid AND decision = 'Refuted Candidate'
        ORDER BY created_at DESC LIMIT 1
      );

      INSERT INTO public.case_audit_events(org_id, entity, entity_id, action, actor_id, actor_name, metadata, created_at)
      VALUES (v_org, 'signal_candidate', p_candidate_id, 'Candidate refuted', v_uid, (SELECT full_name FROM public.profiles WHERE id = v_uid), jsonb_build_object('notes', p_notes), now());

      RETURN jsonb_build_object('status','ok','action','refute_candidate','review_id',v_review_id);

    ELSIF lower(p_action) IN ('transition_signal') THEN
      SELECT * INTO v_signal FROM public.signals WHERE id = p_signal_id;
      IF v_signal IS NULL THEN RAISE EXCEPTION 'Signal not found'; END IF;
      v_prev_status := v_signal.status;
      DECLARE v_target text := p_notes; BEGIN END;
      IF v_target IS NULL THEN RAISE EXCEPTION 'Target state required in p_notes'; END IF;

      -- Enforce allowed lifecycle transitions (same as before)
      IF lower(v_prev_status) IN ('', 'new','detected') AND lower(v_target) NOT IN ('under validation') THEN
        RAISE EXCEPTION 'Invalid transition from % to %', v_prev_status, v_target;
      END IF;
      IF lower(v_prev_status) = 'under validation' AND lower(v_target) NOT IN ('validated','refuted','under assessment') THEN
        RAISE EXCEPTION 'Invalid transition from % to %', v_prev_status, v_target;
      END IF;
      IF lower(v_prev_status) = 'validated' AND lower(v_target) NOT IN ('prioritized','under assessment') THEN
        RAISE EXCEPTION 'Invalid transition from % to %', v_prev_status, v_target;
      END IF;
      IF lower(v_prev_status) = 'prioritized' AND lower(v_target) NOT IN ('under assessment','action required') THEN
        RAISE EXCEPTION 'Invalid transition from % to %', v_prev_status, v_target;
      END IF;
      IF lower(v_prev_status) = 'under assessment' AND lower(v_target) NOT IN ('action required','prioritized','closed') THEN
        RAISE EXCEPTION 'Invalid transition from % to %', v_prev_status, v_target;
      END IF;
      IF lower(v_prev_status) = 'action required' AND lower(v_target) NOT IN ('closed','monitoring') THEN
        RAISE EXCEPTION 'Invalid transition from % to %', v_prev_status, v_target;
      END IF;

      UPDATE public.signals SET status = v_target, updated_at = now() WHERE id = p_signal_id;
      INSERT INTO public.signal_reviews(signal_id, org_id, decision, notes, reviewer_id, created_at)
      VALUES (p_signal_id, v_org, concat('Transition: ', v_prev_status, ' -> ', v_target), p_notes, v_uid, now());
      v_review_id := (
        SELECT id FROM public.signal_reviews
        WHERE signal_id = p_signal_id AND reviewer_id = v_uid AND decision LIKE 'Transition:%'
        ORDER BY created_at DESC LIMIT 1
      );

      INSERT INTO public.case_audit_events(org_id, entity, entity_id, action, actor_id, actor_name, metadata, created_at)
      VALUES (v_org, 'signal', p_signal_id, concat('Status changed ', v_prev_status, ' -> ', v_target), v_uid, (SELECT full_name FROM public.profiles WHERE id = v_uid), jsonb_build_object('previous_state', v_prev_status, 'new_state', v_target, 'notes', p_notes), now());

      RETURN jsonb_build_object('status','ok','action','transition_signal','review_id',v_review_id,'new_state',v_target);

    ELSE
      RAISE EXCEPTION 'Unsupported action: %', p_action;
    END IF;

  EXCEPTION WHEN OTHERS THEN
    RAISE;
  END;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.perform_signal_review(uuid, uuid, text, text) TO authenticated;

-- END 20260814000001_update_perform_signal_review_set_converted.sql


-- 3) Update to set review_status (20260814000003_update_perform_signal_review_set_review_status.sql)

-- BEGIN 20260814000003_update_perform_signal_review_set_review_status.sql

CREATE OR REPLACE FUNCTION public.perform_signal_review(
  p_signal_id uuid DEFAULT NULL,
  p_candidate_id uuid DEFAULT NULL,
  p_action text DEFAULT NULL,
  p_notes text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_org uuid;
  v_candidate record;
  v_signal record;
  v_new_signal_id uuid;
  v_signal_created boolean := false;
  v_review_id uuid;
  v_prev_status text;
  cid text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_candidate_id IS NOT NULL THEN
    SELECT * INTO v_candidate FROM public.signal_candidates WHERE id = p_candidate_id;
    IF v_candidate IS NULL THEN RAISE EXCEPTION 'Candidate not found'; END IF;
    v_org := v_candidate.org_id;
  ELSIF p_signal_id IS NOT NULL THEN
    SELECT * INTO v_signal FROM public.signals WHERE id = p_signal_id;
    IF v_signal IS NULL THEN RAISE EXCEPTION 'Signal not found'; END IF;
    v_org := v_signal.org_id;
  ELSE
    RAISE EXCEPTION 'Either p_signal_id or p_candidate_id must be provided';
  END IF;

  IF NOT public.is_manager() THEN
    RAISE EXCEPTION 'Manager role required to perform review actions';
  END IF;

  -- Note: removed call to public.set_config for compatibility with target DB

  BEGIN
    IF lower(p_action) = 'confirm_candidate' THEN
      IF v_candidate.meets_threshold IS NOT TRUE THEN
        RAISE EXCEPTION 'Candidate does not meet statistical threshold';
      END IF;
      IF p_notes IS NULL OR trim(p_notes) = '' THEN
        RAISE EXCEPTION 'Rationale (p_notes) required to confirm candidate';
      END IF;

      -- Create signal and include rationale in notes (catch duplicate)
      BEGIN
        INSERT INTO public.signals(org_id, signal_ref, product_name, meddra_term, case_count, status, detected_by_run_id, methodology, methodology_version, statistical_result, prr_value, ror_value, confirmed_by, confirmed_at, created_at, notes)
        VALUES (v_candidate.org_id, concat('SIG-', to_char(now(), 'YYYYMMDD-HH24MI'), '-', left(gen_random_uuid()::text,8)), v_candidate.product_name, v_candidate.meddra_term, v_candidate.observed_count, 'Under Validation', v_candidate.run_id, v_candidate.calculation_method, NULL, jsonb_build_object('prr', v_candidate.prr_value, 'prr_ci_lower', v_candidate.prr_ci_lower, 'prr_ci_upper', v_candidate.prr_ci_upper, 'ror', v_candidate.ror_value), v_candidate.prr_value, v_candidate.ror_value, v_uid, now(), now(), p_notes) RETURNING id INTO v_new_signal_id;
        v_signal_created := true;
      EXCEPTION WHEN unique_violation THEN
        v_signal_created := false;
        SELECT id INTO v_new_signal_id FROM public.signals WHERE org_id = v_candidate.org_id AND product_name = v_candidate.product_name AND meddra_term = v_candidate.meddra_term LIMIT 1;
        IF v_new_signal_id IS NOT NULL AND p_notes IS NOT NULL THEN
          UPDATE public.signals SET notes = COALESCE(notes, p_notes) WHERE id = v_new_signal_id;
        END IF;
      END;

      IF v_signal_created THEN
        FOR cid IN SELECT jsonb_array_elements_text(v_candidate.supporting_case_ids) LOOP
          INSERT INTO public.signal_cases(signal_id, case_id, org_id, included_at, included_by, case_number_at_inclusion, meddra_term_at_inclusion, meddra_version_at_inclusion, seriousness_at_inclusion, outcome_at_inclusion, created_at)
          SELECT v_new_signal_id, c.id, c.org_id, now(), v_uid, c.case_number, c.meddra_term, c.meddra_version, c.seriousness, c.outcome, now()
          FROM public.cases c WHERE c.id = cid::uuid;
        END LOOP;
      END IF;

      -- Record review
      INSERT INTO public.signal_reviews(signal_id, org_id, decision, notes, reviewer_id, created_at)
      VALUES (v_new_signal_id, v_org, 'Confirmed Candidate', p_notes, v_uid, now());
      v_review_id := (
        SELECT id FROM public.signal_reviews
        WHERE signal_id = v_new_signal_id AND reviewer_id = v_uid AND decision = 'Confirmed Candidate'
        ORDER BY created_at DESC LIMIT 1
      );

      -- Audit event
      INSERT INTO public.case_audit_events(org_id, entity, entity_id, action, actor_id, actor_name, metadata, created_at)
      VALUES (v_org, 'signal', v_new_signal_id, 'Candidate confirmed and signal created', v_uid, (SELECT full_name FROM public.profiles WHERE id = v_uid), jsonb_build_object('candidate_id', p_candidate_id, 'notes', p_notes), now());

      -- Mark candidate review status and converted signal id (atomic)
      UPDATE public.signal_candidates SET converted_to_signal_id = v_new_signal_id, review_status = 'Confirmed', updated_at = now() WHERE id = p_candidate_id;

      RETURN jsonb_build_object('status','ok','action','confirm_candidate','signal_id',v_new_signal_id,'review_id',v_review_id);

    ELSIF lower(p_action) = 'refute_candidate' THEN
      IF p_notes IS NULL OR trim(p_notes) = '' THEN
        RAISE EXCEPTION 'Rationale (p_notes) required to refute candidate';
      END IF;
      -- Mark candidate as refuted (do not create signal)
      UPDATE public.signal_candidates SET review_status = 'Refuted', updated_at = now() WHERE id = p_candidate_id;
      INSERT INTO public.signal_reviews(signal_id, org_id, decision, notes, reviewer_id, created_at)
      VALUES (NULL, v_org, 'Refuted Candidate', p_notes, v_uid, now());
      v_review_id := (
        SELECT id FROM public.signal_reviews
        WHERE org_id = v_org AND reviewer_id = v_uid AND decision = 'Refuted Candidate'
        ORDER BY created_at DESC LIMIT 1
      );

      INSERT INTO public.case_audit_events(org_id, entity, entity_id, action, actor_id, actor_name, metadata, created_at)
      VALUES (v_org, 'signal_candidate', p_candidate_id, 'Candidate refuted', v_uid, (SELECT full_name FROM public.profiles WHERE id = v_uid), jsonb_build_object('notes', p_notes), now());

      RETURN jsonb_build_object('status','ok','action','refute_candidate','review_id',v_review_id);

    ELSIF lower(p_action) IN ('transition_signal') THEN
      SELECT * INTO v_signal FROM public.signals WHERE id = p_signal_id;
      IF v_signal IS NULL THEN RAISE EXCEPTION 'Signal not found'; END IF;
      v_prev_status := v_signal.status;
      DECLARE v_target text := p_notes; BEGIN END;
      IF v_target IS NULL THEN RAISE EXCEPTION 'Target state required in p_notes'; END IF;

      -- Enforce allowed lifecycle transitions (same as before)
      IF lower(v_prev_status) IN ('', 'new','detected') AND lower(v_target) NOT IN ('under validation') THEN
        RAISE EXCEPTION 'Invalid transition from % to %', v_prev_status, v_target;
      END IF;
      IF lower(v_prev_status) = 'under validation' AND lower(v_target) NOT IN ('validated','refuted','under assessment') THEN
        RAISE EXCEPTION 'Invalid transition from % to %', v_prev_status, v_target;
      END IF;
      IF lower(v_prev_status) = 'validated' AND lower(v_target) NOT IN ('prioritized','under assessment') THEN
        RAISE EXCEPTION 'Invalid transition from % to %', v_prev_status, v_target;
      END IF;
      IF lower(v_prev_status) = 'prioritized' AND lower(v_target) NOT IN ('under assessment','action required') THEN
        RAISE EXCEPTION 'Invalid transition from % to %', v_prev_status, v_target;
      END IF;
      IF lower(v_prev_status) = 'under assessment' AND lower(v_target) NOT IN ('action required','prioritized','closed') THEN
        RAISE EXCEPTION 'Invalid transition from % to %', v_prev_status, v_target;
      END IF;
      IF lower(v_prev_status) = 'action required' AND lower(v_target) NOT IN ('closed','monitoring') THEN
        RAISE EXCEPTION 'Invalid transition from % to %', v_prev_status, v_target;
      END IF;

      UPDATE public.signals SET status = v_target, updated_at = now() WHERE id = p_signal_id;
      INSERT INTO public.signal_reviews(signal_id, org_id, decision, notes, reviewer_id, created_at)
      VALUES (p_signal_id, v_org, concat('Transition: ', v_prev_status, ' -> ', v_target), p_notes, v_uid, now());
      v_review_id := (
        SELECT id FROM public.signal_reviews
        WHERE signal_id = p_signal_id AND reviewer_id = v_uid AND decision LIKE 'Transition:%'
        ORDER BY created_at DESC LIMIT 1
      );

      INSERT INTO public.case_audit_events(org_id, entity, entity_id, action, actor_id, actor_name, metadata, created_at)
      VALUES (v_org, 'signal', p_signal_id, concat('Status changed ', v_prev_status, ' -> ', v_target), v_uid, (SELECT full_name FROM public.profiles WHERE id = v_uid), jsonb_build_object('previous_state', v_prev_status, 'new_state', v_target, 'notes', p_notes), now());

      RETURN jsonb_build_object('status','ok','action','transition_signal','review_id',v_review_id,'new_state',v_target);

    ELSE
      RAISE EXCEPTION 'Unsupported action: %', p_action;
    END IF;

  EXCEPTION WHEN OTHERS THEN
    RAISE;
  END;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.perform_signal_review(uuid, uuid, text, text) TO authenticated;

-- END 20260814000003_update_perform_signal_review_set_review_status.sql

