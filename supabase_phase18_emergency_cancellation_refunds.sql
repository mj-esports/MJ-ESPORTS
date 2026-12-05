-- ============================================================================
-- MJ ESPORTS — Phase 18: Emergency Tournament Cancellation & Wallet Refunds
-- Target Engine: Supabase PostgreSQL
-- Description:
--   1. Redefines public.cancel_tournament_and_refund(TEXT, TEXT) preserving
--      pg_advisory_xact_lock, FOR UPDATE locking, public.is_admin(), and
--      COMPLETED refund idempotency checks.
--   2. Excludes registrations with status IN ('Rejected', 'Cancelled').
--   3. Refunds unlinked VERIFIED rows in public.tournament_payments
--      (registration_id IS NULL, status = 'VERIFIED', amount > 0) via
--      public.record_wallet_ledger_entry, inserts COMPLETED audit rows in
--      public.tournament_refunds, marks the payments REFUNDED, and notifies
--      affected users.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.cancel_tournament_and_refund(
  p_tournament_id TEXT,
  p_reason TEXT DEFAULT 'Tournament Cancelled by Organizer'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tournament RECORD;
  v_reg RECORD;
  v_pay RECORD;
  v_wallet_id UUID;
  v_current_balance NUMERIC(12, 2);
  v_balance_before NUMERIC(12, 2);
  v_balance_after NUMERIC(12, 2);
  v_refund_amount NUMERIC(12, 2);
  v_payment_method TEXT;
  v_orig_pay_id TEXT;
  v_ledger_id UUID;
  v_ledger_res JSONB;
  v_refunded_count INT := 0;
  v_skipped_count INT := 0;
  v_total_refunded NUMERIC(12, 2) := 0.00;
  v_clean_reason TEXT;
  v_raw_digits TEXT;
  v_parsed_fee NUMERIC(12, 2);
BEGIN
  -- 1. Security Check
  IF NOT (public.is_admin() OR (SELECT current_setting('role', true)) = 'service_role') THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'UNAUTHORIZED',
      'message', 'Only administrators can cancel tournaments and issue refunds.'
    );
  END IF;

  IF p_tournament_id IS NULL OR TRIM(p_tournament_id) = '' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'INVALID_TOURNAMENT_ID',
      'message', 'Tournament ID is required.'
    );
  END IF;

  v_clean_reason := COALESCE(NULLIF(TRIM(p_reason), ''), 'Tournament Cancelled by Organizer');

  -- 2. Concurrency Serialization
  PERFORM pg_advisory_xact_lock(hashtext('cancel_tournament_' || TRIM(p_tournament_id)));

  -- 3. Lock Tournament Row FOR UPDATE
  SELECT id, title, status, entry_fee
  INTO v_tournament
  FROM public.tournaments
  WHERE id = TRIM(p_tournament_id)
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'TOURNAMENT_NOT_FOUND',
      'message', 'Tournament does not exist.'
    );
  END IF;

  IF v_tournament.status IN ('Completed', 'Results Pending') THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'CANNOT_CANCEL_COMPLETED_TOURNAMENT',
      'current_status', v_tournament.status,
      'message', 'Cannot cancel a tournament that has already completed or has results pending.'
    );
  END IF;

  -- 4. Parse fallback entry fee
  v_raw_digits := REGEXP_REPLACE(COALESCE(v_tournament.entry_fee, '0'), '[^0-9.]', '', 'g');
  IF v_raw_digits = '' OR v_raw_digits = '.' THEN
    v_parsed_fee := 0.00;
  ELSE
    BEGIN
      v_parsed_fee := TRUNC(v_raw_digits::NUMERIC(12, 2));
    EXCEPTION WHEN OTHERS THEN
      v_parsed_fee := 0.00;
    END;
  END IF;

  -- 5. Discover and Process All Eligible Paid Registrations (excluding Rejected/Cancelled)
  FOR v_reg IN
    SELECT
      tr.id AS registration_id,
      tr.user_id,
      tr.team_name,
      tr.payment_status,
      tr.payment_id,
      tr.status AS registration_status,
      tp.id AS gateway_payment_db_id,
      tp.provider,
      tp.provider_order_id,
      tp.provider_payment_id,
      tp.razorpay_payment_id,
      tp.amount AS gateway_amount,
      wl.id AS wallet_ledger_db_id,
      wl.amount AS wallet_amount
    FROM public.tournament_registrations tr
    LEFT JOIN public.tournament_payments tp
      ON tp.registration_id = tr.id
     AND tp.status = 'CONSUMED'
     AND tp.amount > 0
    LEFT JOIN public.wallet_ledger wl
      ON wl.transaction_type = 'ENTRY_FEE_DEBIT'
     AND wl.direction = 'DEBIT'
     AND wl.source_reference_id = TRIM(p_tournament_id)
     AND (
       wl.metadata->>'registration_id' = tr.id::TEXT
       OR wl.id::TEXT = tr.payment_id
       OR wl.idempotency_key = tr.transaction_id
     )
    WHERE tr.tournament_id = TRIM(p_tournament_id)
      AND COALESCE(tr.status, '') NOT IN ('Rejected', 'Cancelled')
      AND COALESCE(tr.payment_status, '') != 'Free'
      AND COALESCE(tr.payment_id, '') != 'FREE_ENTRY'
      AND NOT EXISTS (
        SELECT 1 FROM public.tournament_refunds ref
        WHERE ref.tournament_id = TRIM(p_tournament_id)
          AND ref.registration_id = tr.id
          AND ref.status = 'COMPLETED'
      )
      AND (
        tp.id IS NOT NULL
        OR wl.id IS NOT NULL
        OR (tr.payment_status = 'Paid' AND tr.payment_id IS NOT NULL AND tr.user_id IS NOT NULL)
      )
    ORDER BY tr.created_at ASC
  LOOP
    IF v_reg.wallet_ledger_db_id IS NOT NULL AND v_reg.wallet_amount > 0 THEN
      v_payment_method := 'WALLET';
      v_refund_amount := TRUNC(v_reg.wallet_amount);
      v_orig_pay_id := v_reg.wallet_ledger_db_id::TEXT;
    ELSIF v_reg.gateway_payment_db_id IS NOT NULL AND v_reg.gateway_amount > 0 THEN
      v_payment_method := COALESCE(v_reg.provider, 'GATEWAY');
      v_refund_amount := TRUNC(v_reg.gateway_amount);
      v_orig_pay_id := COALESCE(v_reg.provider_payment_id, v_reg.razorpay_payment_id, v_reg.provider_order_id, v_reg.gateway_payment_db_id::TEXT);
    ELSE
      v_refund_amount := v_parsed_fee;
      v_payment_method := CASE WHEN v_reg.payment_id ~ '^[0-9a-f-]{36}$' THEN 'WALLET' ELSE 'GATEWAY' END;
      v_orig_pay_id := COALESCE(v_reg.payment_id, 'LEGACY_PAID');
    END IF;

    IF v_refund_amount <= 0.00 OR v_reg.user_id IS NULL THEN
      v_skipped_count := v_skipped_count + 1;
      CONTINUE;
    END IF;

    -- Lock player wallet FOR UPDATE
    SELECT id, balance INTO v_wallet_id, v_current_balance
    FROM public.wallets
    WHERE user_id = v_reg.user_id
    FOR UPDATE;

    IF NOT FOUND THEN
      INSERT INTO public.wallets (user_id, balance, currency, created_at, updated_at)
      VALUES (v_reg.user_id, 0.00, 'INR', NOW(), NOW())
      ON CONFLICT (user_id) DO NOTHING;

      SELECT id, balance INTO v_wallet_id, v_current_balance
      FROM public.wallets
      WHERE user_id = v_reg.user_id
      FOR UPDATE;
    END IF;

    v_balance_before := v_current_balance;
    v_balance_after := v_balance_before + v_refund_amount;

    UPDATE public.wallets
    SET
      balance = v_balance_after,
      updated_at = NOW()
    WHERE id = v_wallet_id;

    -- Insert wallet ledger entry
    INSERT INTO public.wallet_ledger (
      wallet_id,
      user_id,
      transaction_type,
      direction,
      amount,
      balance_before,
      balance_after,
      source_reference_type,
      source_reference_id,
      idempotency_key,
      description,
      metadata,
      created_at
    ) VALUES (
      v_wallet_id,
      v_reg.user_id,
      'REFUND',
      'CREDIT',
      v_refund_amount,
      v_balance_before,
      v_balance_after,
      'tournaments',
      TRIM(p_tournament_id),
      'REFUND-' || TRIM(p_tournament_id) || '-' || v_reg.registration_id::TEXT,
      'Refund: ' || v_tournament.title || ' (Tournament Cancelled)',
      jsonb_build_object(
        'tournament_id', TRIM(p_tournament_id),
        'tournament_title', v_tournament.title,
        'registration_id', v_reg.registration_id,
        'team_name', v_reg.team_name,
        'original_payment_method', v_payment_method,
        'original_payment_reference', v_orig_pay_id,
        'reason', v_clean_reason
      ),
      NOW()
    ) RETURNING id INTO v_ledger_id;

    -- Insert audit row into tournament_refunds
    INSERT INTO public.tournament_refunds (
      tournament_id,
      registration_id,
      user_id,
      amount,
      currency,
      payment_method,
      original_payment_reference,
      wallet_ledger_id,
      status,
      reason,
      created_at,
      completed_at
    ) VALUES (
      TRIM(p_tournament_id),
      v_reg.registration_id,
      v_reg.user_id,
      v_refund_amount,
      'INR',
      v_payment_method,
      v_orig_pay_id,
      v_ledger_id,
      'COMPLETED',
      v_clean_reason,
      NOW(),
      NOW()
    );

    UPDATE public.tournament_registrations
    SET
      status = 'Cancelled',
      payment_status = 'Refunded',
      updated_at = NOW()
    WHERE id = v_reg.registration_id;

    v_refunded_count := v_refunded_count + 1;
    v_total_refunded := v_total_refunded + v_refund_amount;
  END LOOP;

  -- 6. Refund Unlinked VERIFIED Payments (registration_id IS NULL, status = 'VERIFIED')
  FOR v_pay IN
    SELECT tp.*
    FROM public.tournament_payments tp
    WHERE tp.tournament_id = TRIM(p_tournament_id)
      AND tp.registration_id IS NULL
      AND tp.status = 'VERIFIED'
      AND tp.amount > 0
      AND NOT EXISTS (
        SELECT 1 FROM public.tournament_refunds ref
        WHERE ref.tournament_id = TRIM(p_tournament_id)
          AND ref.payment_id = tp.id
          AND ref.status = 'COMPLETED'
      )
    ORDER BY tp.created_at ASC
    FOR UPDATE OF tp
  LOOP
    v_refund_amount := TRUNC(v_pay.amount);
    IF v_refund_amount <= 0.00 OR v_pay.user_id IS NULL THEN
      v_skipped_count := v_skipped_count + 1;
      CONTINUE;
    END IF;

    v_payment_method := UPPER(COALESCE(NULLIF(TRIM(v_pay.provider), ''), 'FAMGATEWAY'));
    IF v_payment_method NOT IN ('WALLET', 'RAZORPAY', 'FAMGATEWAY', 'GATEWAY') THEN
      v_payment_method := 'GATEWAY';
    END IF;
    v_orig_pay_id := COALESCE(v_pay.provider_payment_id, v_pay.razorpay_payment_id, v_pay.provider_order_id, v_pay.id::TEXT);

    v_ledger_res := public.record_wallet_ledger_entry(
      p_user_id => v_pay.user_id,
      p_transaction_type => 'REFUND',
      p_direction => 'CREDIT',
      p_amount => v_refund_amount,
      p_source_reference_type => 'tournament_payments',
      p_source_reference_id => v_pay.id::TEXT,
      p_idempotency_key => 'REFUND-PAY-' || TRIM(p_tournament_id) || '-' || v_pay.id::TEXT,
      p_description => 'Refund: ' || v_tournament.title || ' (Tournament Cancelled)',
      p_metadata => jsonb_build_object(
        'tournament_id', TRIM(p_tournament_id),
        'tournament_title', v_tournament.title,
        'payment_id', v_pay.id,
        'original_payment_method', v_payment_method,
        'original_payment_reference', v_orig_pay_id,
        'reason', v_clean_reason
      )
    );

    IF COALESCE((v_ledger_res->>'success')::BOOLEAN, FALSE) IS NOT TRUE THEN
      RAISE EXCEPTION 'Failed to credit wallet refund for payment %: %',
        v_pay.id, COALESCE(v_ledger_res->>'message', 'Unknown ledger error');
    END IF;

    v_ledger_id := (v_ledger_res->>'transaction_id')::UUID;

    INSERT INTO public.tournament_refunds (
      tournament_id,
      registration_id,
      payment_id,
      user_id,
      amount,
      currency,
      payment_method,
      original_payment_reference,
      wallet_ledger_id,
      status,
      reason,
      created_at,
      completed_at
    ) VALUES (
      TRIM(p_tournament_id),
      NULL,
      v_pay.id,
      v_pay.user_id,
      v_refund_amount,
      COALESCE(NULLIF(TRIM(v_pay.currency), ''), 'INR'),
      v_payment_method,
      v_orig_pay_id,
      v_ledger_id,
      'COMPLETED',
      v_clean_reason,
      NOW(),
      NOW()
    );

    UPDATE public.tournament_payments
    SET
      status = 'REFUNDED',
      updated_at = NOW(),
      metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
        'refunded_at', NOW(),
        'refund_reason', v_clean_reason,
        'refund_ledger_id', v_ledger_id
      )
    WHERE id = v_pay.id;

    IF to_regclass('public.notifications') IS NOT NULL THEN
      INSERT INTO public.notifications (
        user_id,
        title,
        message,
        type,
        link,
        is_read,
        created_at
      ) VALUES (
        v_pay.user_id,
        'Tournament Cancelled — Entry Fee Refunded',
        '₹' || v_refund_amount::TEXT || ' has been refunded to your MJ Esports Wallet for "' || v_tournament.title || '". Reason: ' || v_clean_reason,
        'info',
        '/wallet',
        FALSE,
        NOW()
      );
    END IF;

    v_refunded_count := v_refunded_count + 1;
    v_total_refunded := v_total_refunded + v_refund_amount;
  END LOOP;

  -- 7. Update Tournament Status to 'Cancelled'
  UPDATE public.tournaments
  SET
    status = 'Cancelled',
    updated_at = NOW()
  WHERE id = TRIM(p_tournament_id);

  RETURN jsonb_build_object(
    'success', true,
    'tournament_id', TRIM(p_tournament_id),
    'tournament_title', v_tournament.title,
    'status', 'Cancelled',
    'refunded_count', v_refunded_count,
    'total_refund_amount', v_total_refunded,
    'skipped_count', v_skipped_count,
    'message', 'Tournament cancelled successfully. ' || v_refunded_count || ' eligible entry fee(s) refunded to player wallet(s).'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_tournament_and_refund(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_tournament_and_refund(TEXT, TEXT) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
