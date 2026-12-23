-- Slopboy Database Schema Migration 018 (DOWN)
-- Cleanly rolls back ratings, play stats, moderation reviews, reports, and sharing index.

DROP TABLE IF EXISTS public.game_reports;
DROP TABLE IF EXISTS public.moderation_reviews;
DROP TABLE IF EXISTS public.game_play_stats;
DROP TABLE IF EXISTS public.game_ratings;
DROP INDEX IF EXISTS public.idx_game_access_game_created;

DELETE FROM public.audit_events WHERE target_type = 'report';
ALTER TABLE public.audit_events
  DROP CONSTRAINT IF EXISTS audit_events_target_type_check;
ALTER TABLE public.audit_events
  ADD CONSTRAINT audit_events_target_type_check
  CHECK (target_type IN ('game', 'revision', 'user', 'access', 'library'));
