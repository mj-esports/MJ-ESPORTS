-- ============================================================================
-- MJ ESPORTS — Phase 19: Production Notification Hub & Withdrawal Overload Cleanup
-- Target: Production (fdhjqlejomtgwffqgmoq)
-- ============================================================================

-- 1. Create public.notifications table (matches Phase 10 / 13 / 17 & Navbar.jsx)
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'info'
    CHECK (type IN ('info', 'success', 'warning', 'error', 'payment', 'room', 'prize', 'refund', 'withdrawal')),
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  link TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_created
  ON public.notifications (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON public.notifications (user_id)
  WHERE is_read = FALSE;

-- 2. Enable RLS & Configure Strict Policies
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users Read Own Notifications" ON public.notifications;
CREATE POLICY "Users Read Own Notifications"
  ON public.notifications
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Users Update Own Notifications" ON public.notifications;
CREATE POLICY "Users Update Own Notifications"
  ON public.notifications
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id OR public.is_admin())
  WITH CHECK ((SELECT auth.uid()) = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Users Insert Own Notifications Or Admin Inserts Any" ON public.notifications;
CREATE POLICY "Users Insert Own Notifications Or Admin Inserts Any"
  ON public.notifications
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Admins Delete Notifications" ON public.notifications;
CREATE POLICY "Admins Delete Notifications"
  ON public.notifications
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.notifications TO authenticated, service_role;

-- 3. Enable Supabase Realtime for Navbar Bell Live Updates
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'notifications'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END;
$$;

-- 4. Notification Hub RPCs (mark_notification_as_read & mark_notifications_read)
CREATE OR REPLACE FUNCTION public.mark_notification_as_read(p_notification_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller UUID := auth.uid();
BEGIN
  IF v_caller IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error_code', 'UNAUTHENTICATED');
  END IF;

  UPDATE public.notifications
  SET is_read = TRUE
  WHERE id = p_notification_id
    AND (user_id = v_caller OR public.is_admin());

  RETURN jsonb_build_object('success', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_notifications_read(p_user_id UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller UUID := auth.uid();
  v_target UUID;
BEGIN
  IF v_caller IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error_code', 'UNAUTHENTICATED');
  END IF;

  v_target := COALESCE(p_user_id, v_caller);
  IF v_target != v_caller AND NOT public.is_admin() THEN
    RETURN jsonb_build_object('success', false, 'error_code', 'UNAUTHORIZED');
  END IF;

  UPDATE public.notifications
  SET is_read = TRUE
  WHERE user_id = v_target
    AND is_read = FALSE;

  RETURN jsonb_build_object('success', true);
END;
$$;

REVOKE ALL ON FUNCTION public.mark_notification_as_read(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_notification_as_read(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.mark_notifications_read(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_notifications_read(UUID) TO authenticated, service_role;

-- 5. Drop Legacy 3-Arg Withdrawal Overload (Keep Phase 10.1 4-Arg Version)
DROP FUNCTION IF EXISTS public.request_wallet_withdrawal(NUMERIC, TEXT, TEXT);

NOTIFY pgrst, 'reload schema';
