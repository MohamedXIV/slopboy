/**
 * Parameterized PostgreSQL queries & server data functions for:
 * - #38 Admin publication review queue (creator submit/withdraw, admin approve/reject/unpublish/archive)
 * - #39 User game reports & admin report triage
 *
 * Security invariants:
 * - Admin actions enforce `public.users.role = 'admin'` and `id <> PLATFORM_OWNER_ID` directly in SQL.
 * - Unapproved or private games NEVER become public without an explicit admin approval naming a real revision.
 * - Every moderation and report resolution records an `audit_events` entry atomically in the same SQL statement.
 */

import { neon } from '@neondatabase/serverless';
import { isGameUuid } from '@slopboy/catalog';
import { PLATFORM_OWNER_ID } from './game-ownership.ts';
import {
  MAX_DAILY_REPORTS_PER_USER,
  type ModerationDecisionInput,
  type ReportCategory,
  type ReportResolutionInput,
  type ReportStatus,
  type ReportSubmissionInput,
  type ReviewSubmissionAction,
} from './community-contracts.ts';

function database() {
  const url = process.env.DATABASE_URL;
  if (!url) throw Error('DATABASE_UNAVAILABLE');
  return neon(url);
}

/** Creator submits a private draft for review or withdraws a pending review. */
export const CREATOR_REVIEW_TRANSITION_SQL = `
WITH actor AS (
  SELECT id, role FROM public.users
  WHERE id = $1::uuid AND role <> 'system' AND id <> $2::uuid
),
updated AS (
  UPDATE public.games g
  SET status = CASE WHEN $4 = 'submit' THEN 'review_pending' ELSE 'draft' END,
      updated_at = clock_timestamp()
  FROM actor
  WHERE g.id = $3::uuid
    AND g.visibility = 'private'
    AND ((g.owner_id = actor.id AND g.owner_id <> $2::uuid) OR (g.owner_id = $2::uuid AND actor.role = 'admin'))
    AND (
      ($4 = 'submit' AND g.status = 'draft' AND (
        EXISTS (SELECT 1 FROM public.game_revisions r WHERE r.game_id = g.id)
        OR EXISTS (SELECT 1 FROM public.game_source_drafts d WHERE d.game_id = g.id AND d.engine_manifest IS NOT NULL)
      ))
      OR ($4 = 'withdraw' AND g.status = 'review_pending')
    )
  RETURNING g.id, g.status, g.visibility
),
audited AS (
  INSERT INTO public.audit_events (actor_id, action, target_type, target_id, metadata)
  SELECT $1::uuid,
    CASE WHEN $4 = 'submit' THEN 'game.review_submitted' ELSE 'game.review_withdrawn' END,
    'game', updated.id,
    jsonb_build_object('status', updated.status)
  FROM updated
  RETURNING target_id
)
SELECT updated.id::text AS id, updated.status, updated.visibility
FROM updated
JOIN audited ON audited.target_id = updated.id
`;

/** Admin-only listing of games in moderation queue (review_pending, published, archived). */
export const LIST_ADMIN_REVIEW_QUEUE_SQL = `
WITH admin_actor AS (
  SELECT id FROM public.users
  WHERE id = $1::uuid AND role = 'admin' AND id <> $2::uuid
)
SELECT
  g.id::text AS id,
  g.title,
  g.tagline,
  g.genre,
  g.status,
  g.visibility,
  g.updated_at::text AS updated_at,
  g.current_published_revision_id::text AS current_published_revision_id,
  owner.display_name AS owner_name,
  (SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', r.id::text,
      'number', r.revision_number,
      'status', r.status,
      'engineId', r.engine_id,
      'engineVersion', r.engine_version,
      'createdAt', r.created_at::text
    ) ORDER BY r.revision_number DESC
  ), '[]'::jsonb)
   FROM public.game_revisions r WHERE r.game_id = g.id) AS revisions,
  (SELECT COUNT(*)::int FROM public.game_reports rep
   WHERE rep.game_id = g.id AND rep.status IN ('open', 'reviewing')) AS open_reports,
  (SELECT mr.decision FROM public.moderation_reviews mr
   WHERE mr.game_id = g.id ORDER BY mr.created_at DESC LIMIT 1) AS last_decision,
  (SELECT mr.reason FROM public.moderation_reviews mr
   WHERE mr.game_id = g.id ORDER BY mr.created_at DESC LIMIT 1) AS last_reason,
  (SELECT mr.created_at::text FROM public.moderation_reviews mr
   WHERE mr.game_id = g.id ORDER BY mr.created_at DESC LIMIT 1) AS last_reviewed_at
FROM public.games g
JOIN admin_actor ON TRUE
JOIN public.users owner ON owner.id = g.owner_id
WHERE ($3::text = 'all' AND g.status IN ('review_pending', 'published', 'archived'))
   OR ($3::text <> 'all' AND g.status = $3::text)
ORDER BY
  CASE g.status WHEN 'review_pending' THEN 0 WHEN 'published' THEN 1 ELSE 2 END,
  g.updated_at DESC,
  g.id DESC
LIMIT 100
`;

/** Admin approves a concrete revision and publishes the game atomically. */
export const ADMIN_APPROVE_GAME_SQL = `
WITH admin_actor AS (
  SELECT id FROM public.users
  WHERE id = $1::uuid AND role = 'admin' AND id <> $2::uuid
),
target_rev AS (
  SELECT r.id, r.game_id
  FROM public.game_revisions r, admin_actor
  WHERE r.id = $4::uuid AND r.game_id = $3::uuid
  LIMIT 1
),
rev_updated AS (
  UPDATE public.game_revisions r
  SET status = 'published'
  FROM target_rev
  WHERE r.id = target_rev.id
  RETURNING r.id, r.game_id
),
game_updated AS (
  UPDATE public.games g
  SET status = 'published',
      visibility = 'public',
      current_published_revision_id = rev_updated.id,
      updated_at = clock_timestamp()
  FROM rev_updated
  WHERE g.id = rev_updated.game_id
  RETURNING g.id, g.status, g.visibility, g.current_published_revision_id
),
review_logged AS (
  INSERT INTO public.moderation_reviews (game_id, revision_id, reviewer_id, decision, reason)
  SELECT game_updated.id, game_updated.current_published_revision_id, $1::uuid, 'approved', $5
  FROM game_updated
  RETURNING id
),
audited AS (
  INSERT INTO public.audit_events (actor_id, action, target_type, target_id, metadata)
  SELECT $1::uuid, 'moderation.approved', 'game', game_updated.id,
    jsonb_build_object('revision_id', game_updated.current_published_revision_id, 'reason', $5)
  FROM game_updated
  RETURNING target_id
)
SELECT
  game_updated.id::text AS id,
  game_updated.status,
  game_updated.visibility,
  game_updated.current_published_revision_id::text AS current_published_revision_id
FROM game_updated
JOIN review_logged ON TRUE
JOIN audited ON audited.target_id = game_updated.id
`;

/** Admin rejects, unpublishes, or archives a game atomically (never exposes it publicly). */
export const ADMIN_NON_APPROVE_GAME_SQL = `
WITH admin_actor AS (
  SELECT id FROM public.users
  WHERE id = $1::uuid AND role = 'admin' AND id <> $2::uuid
),
target_game AS (
  SELECT g.id FROM public.games g, admin_actor
  WHERE g.id = $3::uuid
  LIMIT 1
),
rev_updated AS (
  UPDATE public.game_revisions r
  SET status = 'rejected'
  FROM target_game
  WHERE $4 = 'reject' AND $5::uuid IS NOT NULL AND r.id = $5::uuid AND r.game_id = target_game.id
  RETURNING r.id
),
game_updated AS (
  UPDATE public.games g
  SET visibility = 'private',
      status = CASE WHEN $4 = 'reject' THEN 'draft' ELSE 'archived' END,
      current_published_revision_id = CASE WHEN $4 = 'reject' THEN g.current_published_revision_id ELSE NULL END,
      updated_at = clock_timestamp()
  FROM target_game
  WHERE g.id = target_game.id
  RETURNING g.id, g.status, g.visibility, g.current_published_revision_id
),
review_logged AS (
  INSERT INTO public.moderation_reviews (game_id, revision_id, reviewer_id, decision, reason)
  SELECT game_updated.id,
    (SELECT id FROM rev_updated LIMIT 1),
    $1::uuid,
    CASE WHEN $4 = 'reject' THEN 'rejected' WHEN $4 = 'unpublish' THEN 'unpublished' ELSE 'archived' END,
    $6
  FROM game_updated
  RETURNING id
),
audited AS (
  INSERT INTO public.audit_events (actor_id, action, target_type, target_id, metadata)
  SELECT $1::uuid,
    'moderation.' || CASE WHEN $4 = 'reject' THEN 'rejected' WHEN $4 = 'unpublish' THEN 'unpublished' ELSE 'archived' END,
    'game', game_updated.id,
    jsonb_build_object('reason', $6, 'revision_id', $5::text)
  FROM game_updated
  RETURNING target_id
)
SELECT
  game_updated.id::text AS id,
  game_updated.status,
  game_updated.visibility,
  game_updated.current_published_revision_id::text AS current_published_revision_id
FROM game_updated
JOIN review_logged ON TRUE
JOIN audited ON audited.target_id = game_updated.id
`;

/** Signed-in player submits a bounded report on a visible game (public or shared with them). */
export const CREATE_GAME_REPORT_SQL = `
WITH reporter AS (
  SELECT id FROM public.users
  WHERE id = $1::uuid AND role <> 'system' AND id <> $2::uuid
),
visible_game AS (
  SELECT g.id
  FROM public.games g
  CROSS JOIN reporter
  LEFT JOIN public.game_revisions p ON p.id = g.current_published_revision_id
    AND p.game_id = g.id AND p.status = 'published'
  WHERE g.id = $3::uuid
    AND (
      (g.visibility = 'public' AND g.status = 'published' AND p.status = 'published')
      OR EXISTS (
        SELECT 1 FROM public.game_access ga
        WHERE ga.game_id = g.id AND ga.user_id = reporter.id
          AND (ga.expires_at IS NULL OR ga.expires_at > clock_timestamp())
      )
    )
  LIMIT 1
),
daily_quota AS (
  SELECT COUNT(*)::int AS cnt
  FROM public.game_reports r, reporter
  WHERE r.reporter_id = reporter.id AND r.created_at > clock_timestamp() - interval '24 hours'
),
existing_open AS (
  SELECT COUNT(*)::int AS cnt
  FROM public.game_reports r, visible_game, reporter
  WHERE r.game_id = visible_game.id AND r.reporter_id = reporter.id AND r.status IN ('open', 'reviewing')
),
inserted AS (
  INSERT INTO public.game_reports (game_id, reporter_id, category, details)
  SELECT visible_game.id, reporter.id, $4, $5
  FROM visible_game, reporter, daily_quota, existing_open
  WHERE daily_quota.cnt < $6::int AND existing_open.cnt = 0
  RETURNING id, game_id, category, status, created_at
),
audited AS (
  INSERT INTO public.audit_events (actor_id, action, target_type, target_id, metadata)
  SELECT $1::uuid, 'report.submitted', 'report', inserted.id,
    jsonb_build_object('game_id', inserted.game_id, 'category', inserted.category)
  FROM inserted
  RETURNING target_id
)
SELECT
  (SELECT COUNT(*)::int FROM visible_game) AS has_game,
  (SELECT cnt FROM daily_quota) AS daily_count,
  (SELECT cnt FROM existing_open) AS open_count,
  i.id::text AS id,
  i.category,
  i.status,
  i.created_at::text AS created_at
FROM (SELECT 1) AS anchor
LEFT JOIN inserted i ON TRUE
LEFT JOIN audited a ON a.target_id = i.id
`;

/** Admin-only listing of user reports. */
export const LIST_ADMIN_REPORTS_SQL = `
WITH admin_actor AS (
  SELECT id FROM public.users
  WHERE id = $1::uuid AND role = 'admin' AND id <> $2::uuid
)
SELECT
  r.id::text AS id,
  r.game_id::text AS game_id,
  g.title AS game_title,
  g.status AS game_status,
  g.visibility AS game_visibility,
  reporter.display_name AS reporter_name,
  r.category,
  r.details,
  r.status,
  r.resolution_note,
  reviewer.display_name AS reviewer_name,
  r.created_at::text AS created_at,
  r.resolved_at::text AS resolved_at
FROM public.game_reports r
JOIN admin_actor ON TRUE
JOIN public.games g ON g.id = r.game_id
JOIN public.users reporter ON reporter.id = r.reporter_id
LEFT JOIN public.users reviewer ON reviewer.id = r.reviewed_by
WHERE ($3::text = 'all') OR (r.status = $3::text)
ORDER BY
  CASE r.status WHEN 'open' THEN 0 WHEN 'reviewing' THEN 1 ELSE 2 END,
  r.created_at DESC
LIMIT 100
`;

/** Admin updates report status and optionally unpublishes the game atomically. */
export const RESOLVE_ADMIN_REPORT_SQL = `
WITH admin_actor AS (
  SELECT id FROM public.users
  WHERE id = $1::uuid AND role = 'admin' AND id <> $2::uuid
),
updated_report AS (
  UPDATE public.game_reports r
  SET status = $4,
      reviewed_by = admin_actor.id,
      resolution_note = $5,
      resolved_at = CASE WHEN $4 IN ('resolved', 'dismissed') THEN clock_timestamp() ELSE NULL END
  FROM admin_actor
  WHERE r.id = $3::uuid
  RETURNING r.id, r.game_id, r.status, r.resolution_note, r.resolved_at
),
unpublished_game AS (
  UPDATE public.games g
  SET visibility = 'private',
      status = 'archived',
      current_published_revision_id = NULL,
      updated_at = clock_timestamp()
  FROM updated_report
  WHERE $6::boolean = TRUE AND g.id = updated_report.game_id
  RETURNING g.id
),
mod_logged AS (
  INSERT INTO public.moderation_reviews (game_id, revision_id, reviewer_id, decision, reason)
  SELECT unpublished_game.id, NULL, $1::uuid, 'unpublished', $5
  FROM unpublished_game
  RETURNING id
),
audited AS (
  INSERT INTO public.audit_events (actor_id, action, target_type, target_id, metadata)
  SELECT $1::uuid, 'report.updated', 'report', updated_report.id,
    jsonb_build_object(
      'game_id', updated_report.game_id,
      'status', updated_report.status,
      'unpublished_game', $6::boolean
    )
  FROM updated_report
  RETURNING target_id
)
SELECT
  updated_report.id::text AS id,
  updated_report.game_id::text AS game_id,
  updated_report.status,
  updated_report.resolution_note,
  updated_report.resolved_at::text AS resolved_at,
  (SELECT COUNT(*)::int FROM unpublished_game) > 0 AS unpublished_game
FROM updated_report
JOIN audited ON audited.target_id = updated_report.id
LEFT JOIN mod_logged ON TRUE
`;

export interface AdminReviewQueueItem {
  readonly id: string;
  readonly title: string;
  readonly tagline: string | null;
  readonly genre: string;
  readonly status: string;
  readonly visibility: string;
  readonly updatedAt: string;
  readonly currentPublishedRevisionId: string | null;
  readonly ownerName: string;
  readonly revisions: readonly {
    readonly id: string;
    readonly number: number;
    readonly status: string;
    readonly engineId: string;
    readonly engineVersion: string;
    readonly createdAt: string;
  }[];
  readonly openReports: number;
  readonly lastReview: {
    readonly decision: string;
    readonly reason: string | null;
    readonly reviewedAt: string;
  } | null;
}

export interface AdminReportItem {
  readonly id: string;
  readonly gameId: string;
  readonly gameTitle: string;
  readonly gameStatus: string;
  readonly gameVisibility: string;
  readonly reporterName: string;
  readonly category: ReportCategory;
  readonly details: string;
  readonly status: ReportStatus;
  readonly resolutionNote: string | null;
  readonly reviewerName: string | null;
  readonly createdAt: string;
  readonly resolvedAt: string | null;
}

export async function transitionCreatorReview(
  actorId: string,
  gameId: string,
  action: ReviewSubmissionAction,
): Promise<{ readonly id: string; readonly status: string; readonly visibility: string } | null> {
  if (!isGameUuid(gameId)) return null;
  const sql = database();
  const rows = await sql.query(CREATOR_REVIEW_TRANSITION_SQL, [
    actorId,
    PLATFORM_OWNER_ID,
    gameId,
    action,
  ]);
  const row = rows[0] as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    id: String(row.id),
    status: String(row.status),
    visibility: String(row.visibility),
  };
}

export async function listAdminReviewQueue(
  adminId: string,
  statusFilter: 'all' | 'review_pending' | 'published' | 'archived' = 'all',
): Promise<readonly AdminReviewQueueItem[]> {
  const sql = database();
  const rows = await sql.query(LIST_ADMIN_REVIEW_QUEUE_SQL, [
    adminId,
    PLATFORM_OWNER_ID,
    statusFilter,
  ]);
  return rows.map((row) => ({
    id: String(row.id),
    title: String(row.title),
    tagline: typeof row.tagline === 'string' ? row.tagline : null,
    genre: String(row.genre),
    status: String(row.status),
    visibility: String(row.visibility),
    updatedAt: String(row.updated_at),
    currentPublishedRevisionId:
      typeof row.current_published_revision_id === 'string'
        ? row.current_published_revision_id
        : null,
    ownerName: String(row.owner_name),
    revisions: Array.isArray(row.revisions) ? row.revisions : [],
    openReports: Number(row.open_reports ?? 0),
    lastReview:
      typeof row.last_decision === 'string' && typeof row.last_reviewed_at === 'string'
        ? {
            decision: row.last_decision,
            reason: typeof row.last_reason === 'string' ? row.last_reason : null,
            reviewedAt: row.last_reviewed_at,
          }
        : null,
  }));
}

export async function applyAdminModerationDecision(
  adminId: string,
  gameId: string,
  input: ModerationDecisionInput,
): Promise<{
  readonly id: string;
  readonly status: string;
  readonly visibility: string;
  readonly currentPublishedRevisionId: string | null;
} | null> {
  if (!isGameUuid(gameId)) return null;
  const sql = database();
  const rows =
    input.decision === 'approve'
      ? await sql.query(ADMIN_APPROVE_GAME_SQL, [
          adminId,
          PLATFORM_OWNER_ID,
          gameId,
          input.revisionId,
          input.reason,
        ])
      : await sql.query(ADMIN_NON_APPROVE_GAME_SQL, [
          adminId,
          PLATFORM_OWNER_ID,
          gameId,
          input.decision,
          input.revisionId,
          input.reason,
        ]);
  const row = rows[0] as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    id: String(row.id),
    status: String(row.status),
    visibility: String(row.visibility),
    currentPublishedRevisionId:
      typeof row.current_published_revision_id === 'string'
        ? row.current_published_revision_id
        : null,
  };
}

export async function submitGameReport(
  actorId: string,
  gameId: string,
  input: ReportSubmissionInput,
): Promise<
  | { readonly ok: true; readonly reportId: string; readonly status: string; readonly createdAt: string }
  | { readonly ok: false; readonly reason: 'NOT_FOUND' | 'ALREADY_REPORTED' | 'QUOTA_EXCEEDED' }
> {
  if (!isGameUuid(gameId)) return { ok: false, reason: 'NOT_FOUND' };
  const sql = database();
  const rows = await sql.query(CREATE_GAME_REPORT_SQL, [
    actorId,
    PLATFORM_OWNER_ID,
    gameId,
    input.category,
    input.details,
    MAX_DAILY_REPORTS_PER_USER,
  ]);
  const row = rows[0] as Record<string, unknown> | undefined;
  if (!row || Number(row.has_game) !== 1) return { ok: false, reason: 'NOT_FOUND' };
  if (Number(row.open_count) > 0) return { ok: false, reason: 'ALREADY_REPORTED' };
  if (Number(row.daily_count) >= MAX_DAILY_REPORTS_PER_USER) {
    return { ok: false, reason: 'QUOTA_EXCEEDED' };
  }
  if (typeof row.id !== 'string') return { ok: false, reason: 'ALREADY_REPORTED' };
  return {
    ok: true,
    reportId: row.id,
    status: String(row.status),
    createdAt: String(row.created_at),
  };
}

export async function listAdminReports(
  adminId: string,
  statusFilter: 'all' | ReportStatus = 'all',
): Promise<readonly AdminReportItem[]> {
  const sql = database();
  const rows = await sql.query(LIST_ADMIN_REPORTS_SQL, [
    adminId,
    PLATFORM_OWNER_ID,
    statusFilter,
  ]);
  return rows.map((row) => ({
    id: String(row.id),
    gameId: String(row.game_id),
    gameTitle: String(row.game_title),
    gameStatus: String(row.game_status),
    gameVisibility: String(row.game_visibility),
    reporterName: String(row.reporter_name),
    category: String(row.category) as ReportCategory,
    details: String(row.details),
    status: String(row.status) as ReportStatus,
    resolutionNote: typeof row.resolution_note === 'string' ? row.resolution_note : null,
    reviewerName: typeof row.reviewer_name === 'string' ? row.reviewer_name : null,
    createdAt: String(row.created_at),
    resolvedAt: typeof row.resolved_at === 'string' ? row.resolved_at : null,
  }));
}

export async function resolveAdminReport(
  adminId: string,
  reportId: string,
  input: ReportResolutionInput,
): Promise<{
  readonly id: string;
  readonly gameId: string;
  readonly status: ReportStatus;
  readonly resolutionNote: string | null;
  readonly resolvedAt: string | null;
  readonly unpublishedGame: boolean;
} | null> {
  if (!isGameUuid(reportId)) return null;
  const sql = database();
  const rows = await sql.query(RESOLVE_ADMIN_REPORT_SQL, [
    adminId,
    PLATFORM_OWNER_ID,
    reportId,
    input.status,
    input.resolutionNote,
    input.unpublishGame,
  ]);
  const row = rows[0] as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    id: String(row.id),
    gameId: String(row.game_id),
    status: String(row.status) as ReportStatus,
    resolutionNote: typeof row.resolution_note === 'string' ? row.resolution_note : null,
    resolvedAt: typeof row.resolved_at === 'string' ? row.resolved_at : null,
    unpublishedGame: row.unpublished_game === true,
  };
}
