-- ============================================================================
-- MJ ESPORTS — Phase 8Q: Orphan Webhook Evidence Preservation
-- Target Supabase Projects: ltrvgdrjkehidmffznwb (Staging) / fdhjqlejomtgwffqgmoq (Production)
-- Target Engine: PostgreSQL 15+
-- Safety: 100% Non-destructive, Idempotent, Forward-Only, Preserves All Historical Data
--
-- Description:
--   Remediates ORPHAN-UPSERT-OVERWRITE (found in Phase 8P audit):
--   The Phase 8N upsert on public.orphaned_webhook_events with { onConflict: 'order_id' }
--   could overwrite administrator-set investigation fields (admin_notes, status) on
--   repeated webhook re-delivery.
--
--   This migration:
--   1. Adds a redelivery_count column to track how many times a duplicate was received
--      without overwriting any investigation evidence.
--   2. Adds an RPC insert_orphan_webhook_safe() that uses INSERT ... ON CONFLICT DO NOTHING
--      and separately increments only the redelivery_count on conflict — never touching
--      admin_notes, status, payload, utr, or amount.
--   3. Grants the RPC exclusively to service_role.
--
-- Invariants guaranteed:
--   - First unknown-order delivery creates exactly one UNRESOLVED record.
--   - Repeated delivery does not modify admin_notes, status, payload, utr, or amount.
--   - Concurrent duplicate deliveries cannot create more than one orphan record
--     (guaranteed by uq_orphaned_webhook_order unique index from Phase 8N).
--   - Invalid webhook signatures cannot create orphan records (signature check
--     is enforced before this code path in the Edge Function).
--   - Unknown orders never trigger monetary settlement (settlement RPCs are
--     never called from the orphan recording path).
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Add redelivery_count column (idempotent — skips if already present)
-- ---------------------------------------------------------------------------

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name   = 'orphaned_webhook_events'
      AND column_name  = 'redelivery_count'
  ) THEN
    ALTER TABLE public.orphaned_webhook_events
      ADD COLUMN redelivery_count INTEGER NOT NULL DEFAULT 0;

    COMMENT ON COLUMN public.orphaned_webhook_events.redelivery_count IS
      'Counts how many additional webhook deliveries arrived after the first record was created. '
      'Incremented on each re-delivery without modifying any other investigation column.';
  END IF;
END;
$$;


-- ---------------------------------------------------------------------------
-- 2. Evidence-preserving atomic orphan insert RPC
--
-- Strategy:
--   • INSERT ... ON CONFLICT (order_id) DO NOTHING  — first delivery creates
--     the investigation record; subsequent deliveries silently do nothing here.
--   • If a conflict was detected (GET DIAGNOSTICS row_count = 0), issue a
--     targeted UPDATE that ONLY increments redelivery_count. No other column
--     is touched — admin_notes, status, payload, utr and amount remain exactly
--     as the first delivery recorded them.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.insert_orphan_webhook_safe(
  p_order_id   TEXT,
  p_utr        TEXT,
  p_amount     NUMERIC,
  p_payload    JSONB,
  p_admin_note TEXT DEFAULT 'Webhook received for order reference not found in payment records.'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_rows_inserted INTEGER;
  v_clean_id      TEXT;
BEGIN
  -- Security boundary: restricted strictly to service_role (NULL-safe comparison)
  IF current_setting('role', true) IS DISTINCT FROM 'service_role' THEN
    RETURN jsonb_build_object(
      'success',     false,
      'error_code',  'UNAUTHORIZED',
      'message',     'insert_orphan_webhook_safe can only be executed by service_role.'
    );
  END IF;

  v_clean_id := TRIM(p_order_id);
  IF v_clean_id IS NULL OR v_clean_id = '' THEN
    RETURN jsonb_build_object(
      'success',    false,
      'error_code', 'INVALID_ORDER_ID',
      'message',    'Valid order_id is required.'
    );
  END IF;

  -- Attempt evidence-first insert; silently do nothing on duplicate.
  INSERT INTO public.orphaned_webhook_events (
    order_id, utr, amount, payload, status, admin_notes, redelivery_count, created_at
  )
  VALUES (
    v_clean_id,
    p_utr,
    p_amount,
    COALESCE(p_payload, '{}'::jsonb),
    'UNRESOLVED',
    p_admin_note,
    0,
    NOW()
  )
  ON CONFLICT (order_id) DO NOTHING;

  GET DIAGNOSTICS v_rows_inserted = ROW_COUNT;

  IF v_rows_inserted = 1 THEN
    -- First delivery: record was created with full evidence.
    RETURN jsonb_build_object(
      'success',          true,
      'created',          true,
      'redelivery',       false,
      'message',          'Orphan record created for first delivery.'
    );
  ELSE
    -- Re-delivery: conflict hit. Only increment redelivery_count.
    -- No other column is modified — investigation evidence is fully preserved.
    UPDATE public.orphaned_webhook_events
    SET redelivery_count = redelivery_count + 1
    WHERE order_id = v_clean_id;

    RETURN jsonb_build_object(
      'success',          true,
      'created',          false,
      'redelivery',       true,
      'message',          'Re-delivery detected; redelivery_count incremented. Investigation evidence preserved.'
    );
  END IF;
END;
$$;

-- Restrict execution to service_role only.
REVOKE EXECUTE ON FUNCTION public.insert_orphan_webhook_safe(TEXT, TEXT, NUMERIC, JSONB, TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.insert_orphan_webhook_safe(TEXT, TEXT, NUMERIC, JSONB, TEXT) FROM anon;
REVOKE EXECUTE ON FUNCTION public.insert_orphan_webhook_safe(TEXT, TEXT, NUMERIC, JSONB, TEXT) FROM authenticated;
GRANT  EXECUTE ON FUNCTION public.insert_orphan_webhook_safe(TEXT, TEXT, NUMERIC, JSONB, TEXT) TO service_role;


-- ---------------------------------------------------------------------------
-- 3. Verification assertions (run-time guards that halt the migration on
--    any structural inconsistency — never silently succeed on a corrupt schema)
-- ---------------------------------------------------------------------------

DO $$
BEGIN
  -- Assert redelivery_count column exists after migration
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name   = 'orphaned_webhook_events'
      AND column_name  = 'redelivery_count'
  ) THEN
    RAISE EXCEPTION
      'PHASE 8Q MIGRATION FAILED: redelivery_count column not found on orphaned_webhook_events after migration. Halting.';
  END IF;

  -- Assert unique index still exists (must have been created by Phase 8N)
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public'
      AND tablename  = 'orphaned_webhook_events'
      AND indexname  = 'uq_orphaned_webhook_order'
  ) THEN
    RAISE EXCEPTION
      'PHASE 8Q MIGRATION FAILED: Unique index uq_orphaned_webhook_order is missing. '
      'Phase 8N migration must be applied before Phase 8Q. Halting.';
  END IF;

  -- Assert RPC was created
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'insert_orphan_webhook_safe'
  ) THEN
    RAISE EXCEPTION
      'PHASE 8Q MIGRATION FAILED: insert_orphan_webhook_safe function not found after migration. Halting.';
  END IF;

  RAISE NOTICE 'Phase 8Q migration verification passed. Evidence-preserving orphan insert is active.';
END;
$$;

COMMIT;

