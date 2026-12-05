-- ============================================================================
-- MJ ESPORTS — Phase 23: Minimum Withdrawal Threshold Update (₹1 Whole INR)
-- Target Engine: Supabase PostgreSQL
-- Description:
--   1. Drops chk_wallet_withdrawals_amount (and any legacy >= 100 amount CHECK
--      constraints) on public.wallet_withdrawals and recreates
--      chk_wallet_withdrawals_amount with amount >= 1.00.
--   2. Redefines public.request_wallet_withdrawal(NUMERIC, JSONB, TEXT, TEXT)
--      with minimum threshold 1.00 while preserving whole-INR validation,
--      idempotency, and atomic wallet/ledger locking.
-- ============================================================================

DO $$
DECLARE
  v_con RECORD;
BEGIN
  ALTER TABLE public.wallet_withdrawals
    DROP CONSTRAINT IF EXISTS chk_wallet_withdrawals_amount;

  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.wallet_withdrawals'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ~* 'amount\s*>=\s*100'
  LOOP
    EXECUTE format('ALTER TABLE public.wallet_withdrawals DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;

  ALTER TABLE public.wallet_withdrawals
    ADD CONSTRAINT chk_wallet_withdrawals_amount
    CHECK (amount >= 1.00 AND amount = TRUNC(amount) AND amount <= 500000.00);
END $$;

CREATE OR REPLACE FUNCTION public.request_wallet_withdrawal(
  p_amount NUMERIC,
  p_payout_details JSONB DEFAULT '{}'::jsonb,
  p_payout_method TEXT DEFAULT 'UPI',
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id UUID;
  v_clean_amount NUMERIC(12, 2);
  v_clean_method TEXT;
  v_clean_details JSONB;
  v_idempotency_key TEXT;
  v_existing_withdrawal RECORD;
  v_wallet_id UUID;
  v_current_balance NUMERIC(12, 2);
  v_balance_before NUMERIC(12, 2);
  v_balance_after NUMERIC(12, 2);
  v_ledger_id UUID;
  v_withdrawal_id UUID;
BEGIN
  -- 1. Derive user identity from secure session context
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'UNAUTHENTICATED',
      'message', 'You must be logged in to request a withdrawal.'
    );
  END IF;

  -- 2. Validate Amount
  IF p_amount IS NULL OR p_amount <= 0.00 THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'INVALID_AMOUNT',
      'message', 'Withdrawal amount must be strictly greater than 0.'
    );
  END IF;

  -- 2.1 Whole-rupee check
  IF p_amount != TRUNC(p_amount) THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'DECIMAL_AMOUNT_REJECTED',
      'amount', p_amount,
      'message', 'Decimal/paise amounts are not permitted. Withdrawals must be whole INR rupees only.'
    );
  END IF;

  v_clean_amount := TRUNC(p_amount::NUMERIC);

  -- 2.2 Bounds check (Minimum ₹1, Technical ceiling ₹500,000)
  IF v_clean_amount < 1.00 THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'MINIMUM_AMOUNT_REQUIRED',
      'amount', v_clean_amount,
      'message', 'Minimum withdrawal amount is ₹1.'
    );
  END IF;

  IF v_clean_amount > 500000.00 THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'AMOUNT_EXCEEDS_MAXIMUM',
      'amount', v_clean_amount,
      'message', 'Withdrawal amount exceeds safety maximum of ₹500,000.'
    );
  END IF;

  -- 3. Validate Payout Method & Details
  v_clean_method := UPPER(TRIM(COALESCE(p_payout_method, 'UPI')));
  IF v_clean_method NOT IN ('UPI', 'BANK_TRANSFER') THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'INVALID_PAYOUT_METHOD',
      'payout_method', p_payout_method,
      'message', 'Supported payout methods are UPI or BANK_TRANSFER.'
    );
  END IF;

  v_clean_details := COALESCE(p_payout_details, '{}'::jsonb);

  -- 4. Idempotency Handling
  IF p_idempotency_key IS NOT NULL AND TRIM(p_idempotency_key) != '' THEN
    v_idempotency_key := TRIM(p_idempotency_key);

    SELECT id, user_id, amount, status, payout_method, payment_reference, created_at
    INTO v_existing_withdrawal
    FROM public.wallet_withdrawals
    WHERE idempotency_key = v_idempotency_key;

    IF FOUND THEN
      IF v_existing_withdrawal.user_id != v_user_id THEN
        RETURN jsonb_build_object(
          'success', false,
          'error_code', 'IDEMPOTENCY_KEY_REUSED_CROSS_USER',
          'message', 'This idempotency key has already been used by another account.'
        );
      END IF;

      RETURN jsonb_build_object(
        'success', true,
        'idempotent_replay', true,
        'withdrawal_id', v_existing_withdrawal.id,
        'status', v_existing_withdrawal.status,
        'amount', v_existing_withdrawal.amount,
        'payout_method', v_existing_withdrawal.payout_method,
        'created_at', v_existing_withdrawal.created_at,
        'message', 'Withdrawal request already submitted (idempotent replay).'
      );
    END IF;
  ELSE
    v_idempotency_key := gen_random_uuid()::TEXT;
  END IF;

  -- 5. Atomic Wallet Row Lock (FOR UPDATE)
  SELECT id, balance INTO v_wallet_id, v_current_balance
  FROM public.wallets
  WHERE user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'WALLET_NOT_FOUND',
      'message', 'User wallet not found.'
    );
  END IF;

  v_balance_before := v_current_balance;

  -- 6. Check Balance Sufficiency
  IF v_balance_before < v_clean_amount THEN
    RETURN jsonb_build_object(
      'success', false,
      'error_code', 'INSUFFICIENT_FUNDS',
      'current_balance', v_balance_before,
      'requested_amount', v_clean_amount,
      'message', 'Insufficient wallet balance for this withdrawal.'
    );
  END IF;

  v_balance_after := v_balance_before - v_clean_amount;

  -- 7. Pre-generate withdrawal ID for bi-directional reference linking
  v_withdrawal_id := gen_random_uuid();

  -- 8. Debit Wallet Balance
  UPDATE public.wallets
  SET
    balance = v_balance_after,
    updated_at = NOW()
  WHERE id = v_wallet_id;

  -- 9. Insert Immutable Wallet Ledger Entry (DEBIT)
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
    v_user_id,
    'WITHDRAWAL',
    'DEBIT',
    v_clean_amount,
    v_balance_before,
    v_balance_after,
    'wallet_withdrawals',
    v_withdrawal_id::TEXT,
    'withdrawal_debit_' || v_idempotency_key,
    'Wallet Withdrawal Request (' || v_clean_method || ')',
    jsonb_build_object(
      'withdrawal_id', v_withdrawal_id,
      'payout_method', v_clean_method,
      'payout_details', v_clean_details
    ),
    NOW()
  ) RETURNING id INTO v_ledger_id;

  -- 10. Insert Withdrawal Record (status: PENDING)
  INSERT INTO public.wallet_withdrawals (
    id,
    user_id,
    amount,
    currency,
    status,
    payout_method,
    payout_details,
    idempotency_key,
    wallet_ledger_id,
    created_at,
    updated_at
  ) VALUES (
    v_withdrawal_id,
    v_user_id,
    v_clean_amount,
    'INR',
    'PENDING',
    v_clean_method,
    v_clean_details,
    v_idempotency_key,
    v_ledger_id,
    NOW(),
    NOW()
  );

  RETURN jsonb_build_object(
    'success', true,
    'withdrawal_id', v_withdrawal_id,
    'status', 'PENDING',
    'amount', v_clean_amount,
    'balance_before', v_balance_before,
    'balance_after', v_balance_after,
    'ledger_id', v_ledger_id,
    'message', 'Withdrawal request submitted successfully. Amount reserved.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.request_wallet_withdrawal(NUMERIC, JSONB, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_wallet_withdrawal(NUMERIC, JSONB, TEXT, TEXT) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
