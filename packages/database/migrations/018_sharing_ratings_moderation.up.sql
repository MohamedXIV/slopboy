-- Slopboy Database Schema Migration 018 (UP)
-- Scope: Private friend sharing indexes (#35), ratings & play stats (#37),
--        audited moderation reviews (#38), and user reports (#39).

-- Allow report targets in audit_events
ALTER TABLE public.audit_events
  DROP CONSTRAINT IF EXISTS audit_events_target_type_check;
ALTER TABLE public.audit_events
  ADD CONSTRAINT audit_events_target_type_check
  CHECK (target_type IN ('game', 'revision', 'user', 'access', 'library', 'report'));

-- Fast owner listing of explicit friend/tester/collaborator grants
CREATE INDEX IF NOT EXISTS idx_game_access_game_created
  ON public.game_access (game_id, created_at DESC);

-- Verified player ratings (1..5 stars, one per user per game)
CREATE TABLE public.game_ratings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id UUID NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT uq_game_rating_user UNIQUE (game_id, user_id)
);
CREATE INDEX idx_game_ratings_game ON public.game_ratings (game_id);
CREATE INDEX idx_game_ratings_user ON public.game_ratings (user_id);

-- Lightweight aggregate play stats per game (supplements user_library)
CREATE TABLE public.game_play_stats (
  game_id UUID PRIMARY KEY REFERENCES public.games(id) ON DELETE CASCADE,
  play_count BIGINT NOT NULL DEFAULT 0 CHECK (play_count >= 0),
  total_playtime_ms BIGINT NOT NULL DEFAULT 0 CHECK (total_playtime_ms >= 0),
  last_played_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

-- Audited admin moderation reviews (approvals, rejections, unpublish/archive)
CREATE TABLE public.moderation_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id UUID NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  revision_id UUID REFERENCES public.game_revisions(id) ON DELETE SET NULL,
  reviewer_id UUID NOT NULL REFERENCES public.users(id),
  decision TEXT NOT NULL CHECK (decision IN ('approved', 'rejected', 'unpublished', 'archived')),
  reason TEXT CHECK (reason IS NULL OR length(reason) <= 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX idx_moderation_reviews_game
  ON public.moderation_reviews (game_id, created_at DESC);

-- User-submitted game reports for admin moderation (#39)
CREATE TABLE public.game_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id UUID NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  reporter_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('safety', 'copyright', 'broken', 'harassment', 'spam', 'other')),
  details TEXT NOT NULL CHECK (length(trim(details)) >= 10 AND length(details) <= 1000),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewing', 'resolved', 'dismissed')),
  reviewed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  resolution_note TEXT CHECK (resolution_note IS NULL OR length(resolution_note) <= 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  resolved_at TIMESTAMPTZ,
  CONSTRAINT chk_game_reports_resolved_at
    CHECK ((status IN ('resolved', 'dismissed')) = (resolved_at IS NOT NULL))
);
CREATE UNIQUE INDEX uq_open_game_report_per_user
  ON public.game_reports (game_id, reporter_id)
  WHERE status IN ('open', 'reviewing');
CREATE INDEX idx_game_reports_status_created
  ON public.game_reports (status, created_at DESC);
CREATE INDEX idx_game_reports_game_status
  ON public.game_reports (game_id, status);
CREATE INDEX idx_game_reports_reporter_created
  ON public.game_reports (reporter_id, created_at DESC);
