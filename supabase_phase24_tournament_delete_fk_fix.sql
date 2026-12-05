-- ============================================================================
-- MJ ESPORTS — Phase 24: Tournament Deletion Foreign-Key Fix
-- Target Engine: Supabase PostgreSQL
-- Description:
--   1. Makes public.tournament_refunds.tournament_id nullable and updates
--      tournament_refunds_tournament_id_fkey to ON DELETE SET NULL.
--   2. Makes public.wallet_registration_reservations.tournament_id nullable
--      and updates wallet_registration_reservations_tournament_id_fkey to
--      ON DELETE SET NULL.
-- ============================================================================

DO $$
BEGIN
  IF to_regclass('public.tournament_refunds') IS NOT NULL THEN
    ALTER TABLE public.tournament_refunds
      DROP CONSTRAINT IF EXISTS tournament_refunds_tournament_id_fkey;

    IF EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'tournament_refunds'
        AND column_name = 'tournament_id'
        AND is_nullable = 'NO'
    ) THEN
      ALTER TABLE public.tournament_refunds
        ALTER COLUMN tournament_id DROP NOT NULL;
    END IF;

    ALTER TABLE public.tournament_refunds
      ADD CONSTRAINT tournament_refunds_tournament_id_fkey
      FOREIGN KEY (tournament_id) REFERENCES public.tournaments(id) ON DELETE SET NULL;
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.wallet_registration_reservations') IS NOT NULL THEN
    ALTER TABLE public.wallet_registration_reservations
      DROP CONSTRAINT IF EXISTS wallet_registration_reservations_tournament_id_fkey;

    IF EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'wallet_registration_reservations'
        AND column_name = 'tournament_id'
        AND is_nullable = 'NO'
    ) THEN
      ALTER TABLE public.wallet_registration_reservations
        ALTER COLUMN tournament_id DROP NOT NULL;
    END IF;

    ALTER TABLE public.wallet_registration_reservations
      ADD CONSTRAINT wallet_registration_reservations_tournament_id_fkey
      FOREIGN KEY (tournament_id) REFERENCES public.tournaments(id) ON DELETE SET NULL;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

ALTER TABLE public.tournament_refunds
  ALTER COLUMN payment_id DROP NOT NULL;

ALTER TABLE public.tournament_refunds
  DROP CONSTRAINT IF EXISTS tournament_refunds_payment_id_fkey;

ALTER TABLE public.tournament_refunds
  ADD CONSTRAINT tournament_refunds_payment_id_fkey
  FOREIGN KEY (payment_id)
  REFERENCES public.tournament_payments(id)
  ON DELETE SET NULL;

DROP POLICY IF EXISTS "Admins delete tournament_payments" ON public.tournament_payments;
CREATE POLICY "Admins delete tournament_payments"
  ON public.tournament_payments
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Admins delete payout_queue" ON public.payout_queue;
CREATE POLICY "Admins delete payout_queue"
  ON public.payout_queue
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Admins update tournament_refunds" ON public.tournament_refunds;
CREATE POLICY "Admins update tournament_refunds"
  ON public.tournament_refunds
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins update wallet_registration_reservations" ON public.wallet_registration_reservations;
CREATE POLICY "Admins update wallet_registration_reservations"
  ON public.wallet_registration_reservations
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());
