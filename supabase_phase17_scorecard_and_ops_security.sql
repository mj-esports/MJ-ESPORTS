-- ============================================================================
-- MJ ESPORTS — Phase 17: Scorecard, Storage & Match Operations Security
-- Target Engine: Supabase PostgreSQL
-- Description:
--   1. Hardens public.submit_match_scorecard to require an assigned lobby_slot
--      for non-admin callers (ignoring client-supplied p_lobby_slot) and blocks
--      edits to non-PENDING scorecards.
--   2. Revokes direct INSERT, UPDATE, DELETE on public.match_scorecards from
--      authenticated and drops the legacy "Users can insert own scorecards" policy.
--   3. Scopes storage.objects INSERT on bucket 'match-scorecards' to the
--      authenticated caller's own UID prefix ((storage.foldername(name))[1] = auth.uid()::text).
--   4. Hardens INSERT RLS on public.match_operations_audit_log (public.is_admin()
--      AND actor_id = auth.uid()) and public.notifications (cross-user INSERT
--      strictly restricted to public.is_admin()).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. HARDEN PUBLIC.MATCH_SCORECARDS PRIVILEGES & POLICIES
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Users can insert own scorecards" ON public.match_scorecards;
REVOKE INSERT, UPDATE, DELETE ON public.match_scorecards FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. HARDEN STORAGE.OBJECTS UPLOAD POLICY FOR 'match-scorecards'
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Authenticated users can upload match scorecards" ON storage.objects;
CREATE POLICY "Authenticated users can upload match scorecards"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'match-scorecards'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- ----------------------------------------------------------------------------
-- 3. HARDEN PUBLIC.MATCH_OPERATIONS_AUDIT_LOG & PUBLIC.NOTIFICATIONS INSERT RLS
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.match_operations_audit_log') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.match_operations_audit_log ENABLE ROW LEVEL SECURITY';
    EXECUTE 'DROP POLICY IF EXISTS "System insert match audit log" ON public.match_operations_audit_log';
    EXECUTE 'DROP POLICY IF EXISTS "Admins insert match audit log" ON public.match_operations_audit_log';
    EXECUTE $policy$
      CREATE POLICY "Admins insert match audit log"
        ON public.match_operations_audit_log FOR INSERT
        TO authenticated
        WITH CHECK (public.is_admin() AND actor_id = auth.uid())
    $policy$;
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.notifications') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY';
    EXECUTE 'DROP POLICY IF EXISTS "System or Admins insert notifications" ON public.notifications';
    EXECUTE 'DROP POLICY IF EXISTS "Users or Admins insert notifications" ON public.notifications';
    EXECUTE 'DROP POLICY IF EXISTS "Users Insert Own Notifications Or Admin Inserts Any" ON public.notifications';
    EXECUTE $policy$
      CREATE POLICY "Users Insert Own Notifications Or Admin Inserts Any"
        ON public.notifications FOR INSERT
        TO authenticated
        WITH CHECK (public.is_admin() OR auth.uid() = user_id)
    $policy$;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 4. REDEFINE PUBLIC.SUBMIT_MATCH_SCORECARD WITH SLOT & LOCK GUARDS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_match_scorecard(
  p_tournament_id TEXT,
  p_lobby_slot INT,
  p_reported_kills INT,
  p_reported_placement INT DEFAULT NULL,
  p_screenshot_url TEXT DEFAULT NULL,
  p_storage_path TEXT DEFAULT NULL,
  p_ocr_raw_text TEXT DEFAULT NULL,
  p_ocr_candidate_kills INT DEFAULT NULL,
  p_ocr_candidate_placement INT DEFAULT NULL,
  p_ocr_confidence NUMERIC DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id UUID;
  v_is_admin BOOLEAN := FALSE;
  v_tourn RECORD;
  v_checkin RECORD;
  v_target_slot INT;
  v_existing_id UUID;
  v_existing_status TEXT;
  v_new_id UUID;
BEGIN
  -- 1. Verify authentication
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'UNAUTHENTICATED',
      'message', 'Authentication required to submit scorecard.'
    );
  END IF;

  -- 2. Verify tournament and lifecycle state
  SELECT * INTO v_tourn FROM public.tournaments WHERE id = p_tournament_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'TOURNAMENT_NOT_FOUND',
      'message', 'Tournament does not exist.'
    );
  END IF;

  IF v_tourn.status IN ('Completed', 'Cancelled') THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'INVALID_LIFECYCLE_STATE',
      'message', 'Cannot submit scorecards for completed or cancelled tournaments.'
    );
  END IF;

  v_is_admin := public.is_admin();

  -- 3. Verify lobby slot mapping and participant registration
  IF NOT v_is_admin THEN
    SELECT * INTO v_checkin
    FROM public.match_checkins
    WHERE tournament_id = p_tournament_id
      AND user_id = v_user_id;

    IF NOT FOUND THEN
      RETURN jsonb_build_object(
        'success', false,
        'error_code', 'NOT_REGISTERED',
        'message', 'User is not a verified checked-in participant of this tournament.'
      );
    END IF;

    IF v_checkin.lobby_slot IS NULL THEN
      RETURN jsonb_build_object(
        'success', false,
        'error_code', 'SLOT_NOT_ASSIGNED',
        'message', 'Lobby slot has not been assigned for your team yet.'
      );
    END IF;

    v_target_slot := v_checkin.lobby_slot;
  ELSE
    SELECT * INTO v_checkin
    FROM public.match_checkins
    WHERE tournament_id = p_tournament_id
      AND lobby_slot = p_lobby_slot;

    v_target_slot := COALESCE(p_lobby_slot, v_checkin.lobby_slot);
  END IF;

  -- 4. Validate numbers non-negative and placement valid
  IF p_reported_kills IS NULL OR p_reported_kills < 0 OR (p_reported_placement IS NOT NULL AND p_reported_placement < 1) THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'INVALID_INPUT',
      'message', 'Reported kills must be >= 0 and placement must be >= 1.'
    );
  END IF;

  -- 5. Insert or update existing scorecard (locking row to enforce verification status check)
  SELECT id, verification_status INTO v_existing_id, v_existing_status
  FROM public.match_scorecards
  WHERE tournament_id = p_tournament_id
    AND lobby_slot = v_target_slot
  LIMIT 1
  FOR UPDATE;

  IF v_existing_id IS NOT NULL THEN
    IF NOT v_is_admin AND v_existing_status IS DISTINCT FROM 'PENDING' THEN
      RETURN jsonb_build_object(
        'success', false,
        'error_code', 'SCORECARD_LOCKED',
        'message', 'This scorecard has already been reviewed and cannot be modified.'
      );
    END IF;

    UPDATE public.match_scorecards
    SET
      reported_kills = p_reported_kills,
      reported_placement = COALESCE(p_reported_placement, reported_placement),
      screenshot_url = COALESCE(p_screenshot_url, screenshot_url),
      storage_path = COALESCE(p_storage_path, storage_path),
      ocr_raw_text = COALESCE(p_ocr_raw_text, ocr_raw_text),
      ocr_candidate_kills = COALESCE(p_ocr_candidate_kills, ocr_candidate_kills),
      ocr_candidate_placement = COALESCE(p_ocr_candidate_placement, ocr_candidate_placement),
      ocr_confidence = COALESCE(p_ocr_confidence, ocr_confidence),
      updated_at = NOW()
    WHERE id = v_existing_id;
    v_new_id := v_existing_id;
  ELSE
    INSERT INTO public.match_scorecards (
      tournament_id,
      submitted_by,
      lobby_slot,
      registration_id,
      reported_kills,
      reported_placement,
      screenshot_url,
      storage_path,
      ocr_raw_text,
      ocr_candidate_kills,
      ocr_candidate_placement,
      ocr_confidence,
      verification_status
    ) VALUES (
      p_tournament_id,
      v_user_id,
      v_target_slot,
      v_checkin.registration_id,
      p_reported_kills,
      p_reported_placement,
      p_screenshot_url,
      p_storage_path,
      p_ocr_raw_text,
      p_ocr_candidate_kills,
      p_ocr_candidate_placement,
      p_ocr_confidence,
      'PENDING'
    ) RETURNING id INTO v_new_id;
  END IF;

  -- 6. Audit logging
  IF to_regclass('public.match_operations_audit_log') IS NOT NULL THEN
    INSERT INTO public.match_operations_audit_log (
      tournament_id,
      actor_id,
      action,
      details
    ) VALUES (
      p_tournament_id,
      v_user_id,
      'SCORECARD_SUBMITTED',
      jsonb_build_object(
        'scorecard_id', v_new_id,
        'lobby_slot', v_target_slot,
        'reported_kills', p_reported_kills,
        'reported_placement', p_reported_placement
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'scorecard_id', v_new_id,
    'lobby_slot', v_target_slot,
    'verification_status', COALESCE(v_existing_status, 'PENDING'),
    'message', 'Scorecard evidence recorded successfully.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_match_scorecard(TEXT, INT, INT, INT, TEXT, TEXT, TEXT, INT, INT, NUMERIC) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_match_scorecard(TEXT, INT, INT, INT, TEXT, TEXT, TEXT, INT, INT, NUMERIC) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
