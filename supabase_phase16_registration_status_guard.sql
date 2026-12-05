-- ============================================================================
-- MJ ESPORTS — Phase 16: Headless Registration Recovery Status Guard
-- Target Engine: Supabase PostgreSQL
-- Description: Enforces `v_tournament.status = 'Registration Open'` inside
--              `public.recover_tournament_registration_from_payment(UUID)`
--              right after locking the tournament row FOR UPDATE so closed,
--              draft, check-in, or non-open tournaments cannot accept
--              headless registration recovery.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.recover_tournament_registration_from_payment(
  p_payment_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_payment RECORD;
  v_tournament RECORD;
  v_reg_data JSONB;
  v_norm_captain_uid TEXT;
  v_norm_phone TEXT;
  v_norm_teammates TEXT[] := '{}'::TEXT[];
  v_clean_teammate_igns TEXT[] := '{}'::TEXT[];
  v_norm_substitutes TEXT[] := '{}'::TEXT[];
  v_clean_substitute_igns TEXT[] := '{}'::TEXT[];
  v_all_norm_uids TEXT[] := '{}'::TEXT[];
  v_conflict_uid TEXT;
  v_ref_id TEXT;
  v_registration_id UUID;
  v_new_team_json JSONB;
  v_item TEXT;
  v_idx INT;
  v_active_mode TEXT;
  v_team_name TEXT;
  v_captain_name TEXT;
  v_email TEXT;
  v_game TEXT;
  v_refund_res JSONB;
BEGIN
  -- 1. Security check: Only service_role or admin can invoke headless recovery
  IF NOT ((SELECT current_setting('role', true)) = 'service_role' OR public.is_admin()) THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'UNAUTHORIZED',
      'message', 'Execution restricted strictly to service_role or administrators.'
    );
  END IF;

  IF p_payment_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'INVALID_PARAMETERS',
      'message', 'Payment ID is required.'
    );
  END IF;

  -- 2. Lock tournament_payments row FOR UPDATE
  SELECT * INTO v_payment
  FROM public.tournament_payments
  WHERE id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'PAYMENT_NOT_FOUND',
      'message', 'Payment record not found.'
    );
  END IF;

  -- 3. Idempotency Check: Already consumed
  IF v_payment.status = 'CONSUMED' AND v_payment.registration_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'success', true,
      'idempotent_replay', true,
      'registration_id', v_payment.registration_id,
      'status', 'CONSUMED',
      'message', 'Payment was already used for registration.'
    );
  END IF;

  -- If already refunded, exit cleanly
  IF v_payment.status = 'REFUNDED' THEN
    RETURN jsonb_build_object(
      'success', true,
      'already_refunded', true,
      'payment_id', v_payment.id,
      'status', 'REFUNDED',
      'message', 'Payment was already refunded to user wallet.'
    );
  END IF;

  -- 4. Must be in VERIFIED status
  IF v_payment.status != 'VERIFIED' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'PAYMENT_NOT_VERIFIED',
      'current_status', v_payment.status,
      'message', 'Payment status must be VERIFIED to recover registration.'
    );
  END IF;

  -- 5. Inspect stored registration data
  v_reg_data := COALESCE(v_payment.metadata->'registration_data', '{}'::jsonb);

  -- If no registration data was provided at order creation, payment remains VERIFIED
  IF v_reg_data = '{}'::jsonb OR v_reg_data IS NULL THEN
    RETURN jsonb_build_object(
      'success', true,
      'recovered', false,
      'payment_id', v_payment.id,
      'status', 'VERIFIED',
      'message', 'Payment is verified. Awaiting player registration submission.'
    );
  END IF;

  -- 6. Lock target tournament row FOR UPDATE
  SELECT * INTO v_tournament
  FROM public.tournaments
  WHERE id = v_payment.tournament_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'TOURNAMENT_NOT_FOUND',
      'message', 'Associated tournament not found.'
    );
  END IF;

  -- 6.1 Authoritative Tournament Status Guard: Only 'Registration Open' tournaments accept registrations
  IF v_tournament.status != 'Registration Open' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'REGISTRATION_CLOSED',
      'message', 'Registration for this tournament is currently closed.'
    );
  END IF;

  -- 7. Check Slot Capacity: If full, automatically credit player's wallet!
  IF COALESCE(v_tournament.registered_teams, 0) >= COALESCE(v_tournament.max_teams, 32) THEN
    v_refund_res := public.refund_unregistered_verified_payment(p_payment_id, 'Tournament Full Capacity');
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'TOURNAMENT_FULL_REFUNDED',
      'refund_result', v_refund_res,
      'message', 'All registration slots for this tournament are full. Entry fee has been automatically credited to user wallet.'
    );
  END IF;

  -- 8. Extract & Validate Registration Fields
  v_team_name := TRIM(COALESCE(v_reg_data->>'teamName', 'Team ' || SUBSTRING(v_payment.user_id::TEXT FROM 1 FOR 6)));
  v_captain_name := TRIM(COALESCE(v_reg_data->>'captainName', 'Captain'));
  v_email := TRIM(COALESCE(v_reg_data->>'email', ''));
  v_norm_phone := TRIM(COALESCE(v_reg_data->>'whatsappNumber', ''));
  v_norm_captain_uid := TRIM(COALESCE(v_reg_data->>'freeFireUid', v_reg_data->>'captainUid', ''));
  v_active_mode := COALESCE(NULLIF(TRIM(v_reg_data->>'mode'), ''), v_tournament.mode, 'Squad');
  v_ref_id := COALESCE(NULLIF(TRIM(v_reg_data->>'refId'), ''), 'MJ-' || UPPER(SUBSTRING(MD5(RANDOM()::TEXT) FROM 1 FOR 6)));
  v_game := COALESCE(v_tournament.game, 'Free Fire MAX');

  IF v_norm_captain_uid = '' OR NOT (v_norm_captain_uid ~ '^[0-9]{10}$') THEN
    v_refund_res := public.refund_unregistered_verified_payment(p_payment_id, 'Invalid Captain UID');
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'INVALID_GAME_UID_REFUNDED',
      'refund_result', v_refund_res,
      'message', 'Valid 10-digit Captain Game Character UID is required. Entry fee refunded to wallet.'
    );
  END IF;
  v_all_norm_uids := v_all_norm_uids || v_norm_captain_uid;

  -- Teammates array
  IF v_reg_data->'teammates' IS NOT NULL AND jsonb_array_length(v_reg_data->'teammates') > 0 THEN
    FOR v_idx IN 0..(jsonb_array_length(v_reg_data->'teammates') - 1) LOOP
      v_item := TRIM(COALESCE(v_reg_data->'teammates'->>v_idx, ''));
      IF v_item != '' THEN
        IF NOT (v_item ~ '^[0-9]{10}$') THEN
          v_refund_res := public.refund_unregistered_verified_payment(p_payment_id, 'Invalid Teammate UID');
          RETURN jsonb_build_object(
            'success', false,
            'error_code', 'INVALID_GAME_UID_REFUNDED',
            'refund_result', v_refund_res,
            'message', 'Teammate Game UID must be exactly 10 numeric digits. Entry fee refunded to wallet.'
          );
        END IF;
        v_norm_teammates := v_norm_teammates || v_item;
        v_all_norm_uids := v_all_norm_uids || v_item;
        v_clean_teammate_igns := v_clean_teammate_igns || COALESCE(v_reg_data->'teammateIgns'->>v_idx, 'Player ' || (v_idx + 1));
      END IF;
    END LOOP;
  END IF;

  -- 9. Check intra-roster duplicate UIDs
  IF (SELECT COUNT(*) FROM unnest(v_all_norm_uids)) != (SELECT COUNT(DISTINCT x) FROM unnest(v_all_norm_uids) x) THEN
    v_refund_res := public.refund_unregistered_verified_payment(p_payment_id, 'Duplicate UIDs in Roster');
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'INVALID_ROSTER_REFUNDED',
      'refund_result', v_refund_res,
      'message', 'Duplicate Game UIDs detected within the submitted roster. Entry fee refunded to wallet.'
    );
  END IF;

  -- 10. Check if user is already registered for this tournament
  IF EXISTS (
    SELECT 1 FROM public.tournament_registrations
    WHERE tournament_id = v_payment.tournament_id
      AND user_id = v_payment.user_id
      AND status != 'Rejected'
  ) THEN
    v_refund_res := public.refund_unregistered_verified_payment(p_payment_id, 'Duplicate User Registration');
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'DUPLICATE_USER_REFUNDED',
      'refund_result', v_refund_res,
      'message', 'User is already registered for this tournament. Duplicate entry fee refunded to wallet.'
    );
  END IF;

  -- 11. Check tournament-wide UID collision
  SELECT tp.game_uid INTO v_conflict_uid
  FROM public.tournament_players tp
  JOIN public.tournament_registrations tr ON tr.id = tp.registration_id
  WHERE tp.tournament_id = v_payment.tournament_id
    AND tr.status != 'Rejected'
    AND UPPER(TRIM(tp.game_uid)) = ANY(v_all_norm_uids)
  LIMIT 1;

  IF FOUND THEN
    v_refund_res := public.refund_unregistered_verified_payment(p_payment_id, 'Game UID Collision (' || v_conflict_uid || ')');
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'UID_ALREADY_REGISTERED_REFUNDED',
      'conflicting_uid', v_conflict_uid,
      'refund_result', v_refund_res,
      'message', 'Game UID ' || v_conflict_uid || ' is already registered in this tournament. Entry fee refunded to wallet.'
    );
  END IF;

  -- 12. Insert into tournament_registrations
  INSERT INTO public.tournament_registrations (
    tournament_id,
    user_id,
    team_name,
    captain_name,
    email,
    whatsapp_number,
    free_fire_uid,
    payment_status,
    payment_id,
    transaction_id,
    status,
    registered_at
  ) VALUES (
    v_payment.tournament_id,
    v_payment.user_id,
    v_team_name,
    v_captain_name,
    v_email,
    v_norm_phone,
    v_norm_captain_uid,
    'Paid',
    COALESCE(v_payment.provider_payment_id, v_payment.provider_order_id, v_payment.id::TEXT),
    COALESCE(v_payment.provider_payment_id, v_payment.provider_order_id, v_payment.id::TEXT),
    'Approved',
    NOW()
  ) RETURNING id INTO v_registration_id;

  -- 13. Atomically consume payment record
  UPDATE public.tournament_payments
  SET
    registration_id = v_registration_id,
    status = 'CONSUMED',
    consumed_at = NOW(),
    updated_at = NOW()
  WHERE id = v_payment.id;

  -- 14. Insert Captain into tournament_players
  INSERT INTO public.tournament_players (
    tournament_id,
    registration_id,
    user_id,
    game,
    game_uid,
    canonical_ign,
    normalized_ign,
    player_role,
    identity_status
  ) VALUES (
    v_payment.tournament_id,
    v_registration_id,
    v_payment.user_id,
    v_game,
    v_norm_captain_uid,
    v_captain_name,
    LOWER(v_captain_name),
    'Captain',
    'REGISTERED'
  );

  -- 15. Insert Teammates into tournament_players
  IF array_length(v_norm_teammates, 1) > 0 THEN
    FOR v_idx IN 1..array_length(v_norm_teammates, 1) LOOP
      INSERT INTO public.tournament_players (
        tournament_id,
        registration_id,
        user_id,
        game,
        game_uid,
        canonical_ign,
        normalized_ign,
        player_role,
        identity_status
      ) VALUES (
        v_payment.tournament_id,
        v_registration_id,
        NULL,
        v_game,
        v_norm_teammates[v_idx],
        v_clean_teammate_igns[v_idx],
        LOWER(TRIM(v_clean_teammate_igns[v_idx])),
        'Member',
        'REGISTERED'
      );
    END LOOP;
  END IF;

  -- 16. Build teams_list JSON and update tournament
  v_new_team_json := jsonb_build_object(
    'id', v_ref_id,
    'refId', v_ref_id,
    'name', v_team_name,
    'captain', v_captain_name,
    'freeFireUid', v_norm_captain_uid,
    'mode', v_active_mode,
    'status', 'Approved',
    'paymentStatus', 'Paid',
    'paymentId', COALESCE(v_payment.provider_payment_id, v_payment.provider_order_id, v_payment.id::TEXT),
    'registeredAt', NOW(),
    'source', 'webhook_recovery'
  );

  UPDATE public.tournaments
  SET
    registered_teams = registered_teams + 1,
    teams_list = COALESCE(teams_list, '[]'::jsonb) || v_new_team_json,
    updated_at = NOW()
  WHERE id = v_payment.tournament_id;

  RETURN jsonb_build_object(
    'success', true,
    'recovered', true,
    'registration_id', v_registration_id,
    'status', 'CONSUMED',
    'teamRecord', v_new_team_json
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.recover_tournament_registration_from_payment(UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.recover_tournament_registration_from_payment(UUID) FROM anon;
REVOKE EXECUTE ON FUNCTION public.recover_tournament_registration_from_payment(UUID) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.recover_tournament_registration_from_payment(UUID) TO service_role;
