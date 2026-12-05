-- ============================================================================
-- MJ ESPORTS — Phase 20: Room ID & Password Publication Notifications
-- Target Engine: Supabase PostgreSQL
-- Description:
--   Dispatches an in-app notification (type = 'room') to all active registered
--   players in public.tournament_registrations whenever an administrator
--   publishes or updates Room ID & Password on public.tournaments
--   (room_status = 'Published' with a non-empty room_id).
-- ============================================================================

CREATE OR REPLACE FUNCTION public.notify_registered_players_room_published()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF to_regclass('public.notifications') IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.room_status = 'Published'
     AND NULLIF(TRIM(COALESCE(NEW.room_id, '')), '') IS NOT NULL
     AND (
       OLD.room_status IS DISTINCT FROM 'Published'
       OR OLD.room_id IS DISTINCT FROM NEW.room_id
       OR OLD.room_password IS DISTINCT FROM NEW.room_password
     ) THEN
    INSERT INTO public.notifications (
      user_id,
      title,
      message,
      type,
      link,
      is_read,
      created_at
    )
    SELECT DISTINCT
      tr.user_id,
      'Room ID & Password Published',
      'Room credentials are now live for "' || COALESCE(NEW.title, 'Tournament') || '". Tap to view your Room ID & Password.',
      'room',
      '/tournaments/' || NEW.id,
      FALSE,
      NOW()
    FROM public.tournament_registrations tr
    WHERE tr.tournament_id = NEW.id
      AND tr.user_id IS NOT NULL
      AND COALESCE(tr.status, '') NOT IN ('Rejected', 'Cancelled');
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_room_credentials_published ON public.tournaments;
CREATE TRIGGER trg_notify_room_credentials_published
  AFTER UPDATE OF room_status, room_id, room_password ON public.tournaments
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_registered_players_room_published();

NOTIFY pgrst, 'reload schema';
