-- ============================================================================
-- MJ ESPORTS — Phase 22: Wallet Unification & Top-Up Settlement Fix
-- Target Engine: Supabase PostgreSQL
-- Description:
--   1. Idempotently aligns public.wallet_topups with provider, provider_order_id,
--      and provider_payment_id columns, drops NOT NULL on razorpay_order_id,
--      backfills legacy rows, and adds lookup indexes.
--   2. Upgrades public.admin_process_prize_credit so prize credits atomically
--      credit public.wallets and record 'PRIZE_CREDIT' in public.wallet_ledger
--      (via public.record_wallet_ledger_entry), while keeping public.profiles
--      earnings/wallet_balance and legacy wallet_transactions in sync.
--   3. Provides the canonical root definition of public.settle_wallet_topup_v2
--      selecting only valid columns (removing the broken v_topup.razorpay_payment_id
--      reference on COMPLETED idempotent replays).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. IDEMPOTENT SCHEMA ALIGNMENT FOR PUBLIC.WALLET_TOPUPS
-- ----------------------------------------------------------------------------
ALTER TABLE public.wallet_topups
  ADD COLUMN IF NOT EXISTS provider text,
  ADD COLUMN IF NOT EXISTS provider_order_id text,
  ADD COLUMN IF NOT EXISTS provider_payment_id text;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'wallet_topups'
      AND column_name = 'razorpay_order_id'
      AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE public.wallet_topups
      ALTER COLUMN razorpay_order_id DROP NOT NULL;
  END IF;
END $$;

UPDATE public.wallet_topups
SET
  provider = COALESCE(provider, 'FAMGATEWAY'),
  provider_order_id = COALESCE(provider_order_id, razorpay_order_id),
  provider_payment_id = COALESCE(provider_payment_id, razorpay_payment_id)
WHERE provider IS NULL
   OR provider_order_id IS NULL
   OR (provider_payment_id IS NULL AND razorpay_payment_id IS NOT NULL);

CREATE INDEX IF NOT EXISTS idx_wallet_topups_provider_order_id
  ON public.wallet_topups(provider_order_id)
  WHERE provider_order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_wallet_topups_provider_payment_id
  ON public.wallet_topups(provider_payment_id)
  WHERE provider_payment_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 1. UNIFY ADMIN_PROCESS_PRIZE_CREDIT AROUND WALLETS & WALLET_LEDGER
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_process_prize_credit(
  p_target_user_id UUID,
  p_tournament_id TEXT,
  p_amount NUMERIC,
  p_description TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_target_profile RECORD;
  v_clean_amount NUMERIC(12, 2);
  v_new_balance NUMERIC(12, 2);
  v_prev_earnings_num NUMERIC(12, 2);
  v_new_earnings_num NUMERIC(12, 2);
  v_new_earnings_str TEXT;
  v_ledger_res JSONB;
  v_tx_id UUID;
BEGIN
  -- 1. Verify admin or service_role
  IF NOT (public.is_admin() OR (SELECT current_setting('role', true)) = 'service_role') THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'UNAUTHORIZED',
      'message', 'Only platform administrators can allocate prize credits.'
    );
  END IF;

  -- 2. Validate whole-rupee amount & target user
  IF p_amount IS NULL OR p_amount < 1.00 OR p_amount != TRUNC(p_amount) THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'INVALID_AMOUNT',
      'message', 'Prize credit amount must be a whole INR rupee amount >= ₹1.'
    );
  END IF;

  v_clean_amount := TRUNC(p_amount::NUMERIC);

  SELECT * INTO v_target_profile
  FROM public.profiles
  WHERE id = p_target_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'USER_NOT_FOUND',
      'message', 'Target player profile not found.'
    );
  END IF;

  -- 3. Authoritatively credit public.wallets & record 'PRIZE_CREDIT' in public.wallet_ledger
  v_ledger_res := public.record_wallet_ledger_entry(
    p_user_id => p_target_user_id,
    p_transaction_type => 'PRIZE_CREDIT',
    p_direction => 'CREDIT',
    p_amount => v_clean_amount,
    p_source_reference_type => CASE WHEN NULLIF(TRIM(p_tournament_id), '') IS NOT NULL THEN 'tournaments' ELSE NULL END,
    p_source_reference_id => NULLIF(TRIM(p_tournament_id), ''),
    p_idempotency_key => NULL,
    p_description => COALESCE(NULLIF(TRIM(p_description), ''), 'Tournament Prize Allocation'),
    p_metadata => jsonb_build_object(
      'tournament_id', NULLIF(TRIM(p_tournament_id), ''),
      'source', 'admin_process_prize_credit'
    )
  );

  IF COALESCE((v_ledger_res->>'success')::BOOLEAN, FALSE) IS NOT TRUE THEN
    RETURN v_ledger_res;
  END IF;

  v_tx_id := (v_ledger_res->>'transaction_id')::UUID;
  v_new_balance := COALESCE((v_ledger_res->>'balance_after')::NUMERIC(12, 2), 0.00);

  -- 4. Safely update TEXT earnings and legacy profiles.wallet_balance for backwards compatibility
  v_prev_earnings_num := COALESCE(
    NULLIF(
      regexp_replace(
        COALESCE(v_target_profile.earnings, '₹0'),
        '[^0-9.]',
        '',
        'g'
      ),
      ''
    )::numeric,
    0.00
  );

  v_new_earnings_num := v_prev_earnings_num + v_clean_amount;
  v_new_earnings_str := '₹' || trim(to_char(v_new_earnings_num, 'FM999,999,999,990'));

  UPDATE public.profiles
  SET
    wallet_balance = v_new_balance,
    earnings = v_new_earnings_str,
    updated_at = NOW()
  WHERE id = p_target_user_id;

  -- 5. Sync legacy wallet_transactions if table exists
  IF to_regclass('public.wallet_transactions') IS NOT NULL THEN
    INSERT INTO public.wallet_transactions (
      user_id,
      type,
      amount,
      description,
      tournament_id,
      status
    ) VALUES (
      p_target_user_id,
      'Prize Credit',
      v_clean_amount,
      COALESCE(NULLIF(TRIM(p_description), ''), 'Tournament Prize Allocation'),
      p_tournament_id,
      'Completed'
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'transaction_id', v_tx_id,
    'wallet_balance', v_new_balance,
    'earnings', v_new_earnings_str,
    'message', 'Prize credit allocated successfully.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_process_prize_credit(UUID, TEXT, NUMERIC, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_process_prize_credit(UUID, TEXT, NUMERIC, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. CANONICAL SETTLE_WALLET_TOPUP_V2 (FIXES MISSING RAZORPAY_PAYMENT_ID FIELD)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.settle_wallet_topup_v2(
  p_topup_id UUID,
  p_provider_payment_id TEXT,
  p_provider_order_id TEXT DEFAULT NULL,
  p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_topup RECORD;
  v_wallet RECORD;
  v_clean_payment_id TEXT;
  v_clean_order_id TEXT;
  v_ledger_res JSONB;
  v_existing_settlement RECORD;
BEGIN
  -- 1. Security Boundary: Restricted strictly to service_role
  IF (SELECT current_setting('role', true)) != 'service_role' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'UNAUTHORIZED',
      'message', 'settle_wallet_topup_v2 can only be executed by service_role.'
    );
  END IF;

  -- 2. Validate input parameters
  IF p_topup_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'INVALID_PARAMETERS',
      'message', 'Top-up ID is required.'
    );
  END IF;

  v_clean_payment_id := TRIM(p_provider_payment_id);
  IF v_clean_payment_id IS NULL OR v_clean_payment_id = '' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'INVALID_PAYMENT_ID',
      'message', 'Valid provider payment reference (UTR) is required.'
    );
  END IF;

  v_clean_order_id := NULLIF(TRIM(p_provider_order_id), '');

  -- 3. Lock wallet_topups row FOR UPDATE
  SELECT id, user_id, wallet_id, amount, currency, status, provider, provider_order_id, provider_payment_id, client_idempotency_key
  INTO v_topup
  FROM public.wallet_topups
  WHERE id = p_topup_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'TOPUP_NOT_FOUND',
      'message', 'Top-up record not found.'
    );
  END IF;

  -- Order ID cross-check if supplied
  IF v_clean_order_id IS NOT NULL AND v_topup.provider_order_id IS NOT NULL AND v_topup.provider_order_id != v_clean_order_id THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'ORDER_MISMATCH',
      'message', 'Order reference does not match top-up record.'
    );
  END IF;

  -- 4. Idempotency Check: If already COMPLETED
  IF v_topup.status = 'COMPLETED' THEN
    IF v_topup.provider_payment_id = v_clean_payment_id THEN
      RETURN jsonb_build_object(
        'success', true,
        'already_settled', true,
        'topup_id', v_topup.id,
        'amount', v_topup.amount,
        'wallet_id', v_topup.wallet_id,
        'message', 'Top-up was already settled successfully (idempotent replay).'
      );
    ELSE
      RETURN jsonb_build_object(
        'success', false,
        'error_code', 'PAYMENT_MISMATCH',
        'message', 'Top-up already completed with a different payment reference.'
      );
    END IF;
  END IF;

  -- 5. Strict State Machine: Only PENDING top-ups can transition to COMPLETED
  IF v_topup.status != 'PENDING' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'INVALID_TOPUP_STATE',
      'current_status', v_topup.status,
      'message', 'Cannot settle top-up that is not in PENDING state.'
    );
  END IF;

  -- 6. Pre-Settlement Balance Ceiling Check: Lock wallet row FOR UPDATE
  SELECT id, balance INTO v_wallet
  FROM public.wallets
  WHERE id = v_topup.wallet_id AND user_id = v_topup.user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'WALLET_NOT_FOUND',
      'message', 'Associated wallet record not found.'
    );
  END IF;

  IF (v_wallet.balance + v_topup.amount) > 200.00 THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'WALLET_LIMIT_EXCEEDED',
      'current_balance', v_wallet.balance,
      'requested_credit', v_topup.amount,
      'maximum_allowed_credit', GREATEST(0.00, 200.00 - v_wallet.balance),
      'message', 'Top-up rejected: wallet balance cannot exceed ₹200.00.'
    );
  END IF;

  -- 7. Record in public.payment_settlements with STRICT UNIQUE ENFORCEMENT
  BEGIN
    INSERT INTO public.payment_settlements (
      provider, provider_payment_id, category, order_id, user_id, amount, currency, metadata, settled_at
    )
    VALUES (
      COALESCE(v_topup.provider, 'FAMGATEWAY'),
      v_clean_payment_id,
      'WALLET',
      COALESCE(v_topup.provider_order_id, v_clean_order_id, v_topup.id::TEXT),
      v_topup.user_id,
      v_topup.amount,
      COALESCE(v_topup.currency, 'INR'),
      COALESCE(p_metadata, '{}'::jsonb),
      NOW()
    );
  EXCEPTION WHEN unique_violation THEN
    SELECT category, order_id INTO v_existing_settlement
    FROM public.payment_settlements
    WHERE provider = COALESCE(v_topup.provider, 'FAMGATEWAY') AND provider_payment_id = v_clean_payment_id;

    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'PAYMENT_ALREADY_USED',
      'message', 'This payment reference (UTR) has already been credited to another ' || COALESCE(v_existing_settlement.category, 'transaction') || ' order.'
    );
  END;

  -- 8. Atomically Record Credit in public.wallet_ledger
  v_ledger_res := public.record_wallet_ledger_entry(
    p_user_id => v_topup.user_id,
    p_transaction_type => 'DEPOSIT',
    p_direction => 'CREDIT',
    p_amount => v_topup.amount,
    p_source_reference_type => 'WALLET_TOPUP',
    p_source_reference_id => v_topup.id::TEXT,
    p_idempotency_key => 'settle_' || v_topup.id::TEXT || '_' || v_clean_payment_id,
    p_description => 'Online Wallet Top-up (' || COALESCE(v_topup.provider, 'PAYMENT') || ')',
    p_metadata => jsonb_build_object(
      'topup_id', v_topup.id,
      'provider', v_topup.provider,
      'provider_order_id', v_topup.provider_order_id,
      'provider_payment_id', v_clean_payment_id,
      'client_idempotency_key', v_topup.client_idempotency_key,
      'extra', COALESCE(p_metadata, '{}'::jsonb)
    )
  );

  IF NOT (v_ledger_res->>'success')::BOOLEAN THEN
    RETURN v_ledger_res;
  END IF;

  -- 9. Update wallet_topups Status to COMPLETED
  UPDATE public.wallet_topups
  SET
    status = 'COMPLETED',
    provider_payment_id = v_clean_payment_id,
    completed_at = NOW(),
    updated_at = NOW(),
    metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
      'settled_at', NOW(),
      'ledger_transaction_id', v_ledger_res->>'transaction_id',
      'balance_after', v_ledger_res->>'balance_after'
    )
  WHERE id = v_topup.id;

  -- 10. Synchronize payment_orders Status to COMPLETED
  UPDATE public.payment_orders
  SET
    status = 'COMPLETED',
    updated_at = NOW()
  WHERE provider = COALESCE(v_topup.provider, 'FAMGATEWAY')
    AND provider_order_id = COALESCE(v_topup.provider_order_id, v_clean_order_id);

  -- 11. Return confirmation with authoritative balance
  RETURN jsonb_build_object(
    'success', true,
    'topup_id', v_topup.id,
    'amount', v_topup.amount,
    'balance_before', v_ledger_res->>'balance_before',
    'balance_after', v_ledger_res->>'balance_after',
    'transaction_id', v_ledger_res->>'transaction_id',
    'message', 'Wallet top-up settled and credited successfully.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.settle_wallet_topup_v2(UUID, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.settle_wallet_topup_v2(UUID, TEXT, TEXT, JSONB) TO service_role;

NOTIFY pgrst, 'reload schema';
