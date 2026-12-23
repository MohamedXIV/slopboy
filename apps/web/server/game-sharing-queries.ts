/**
 * Parameterized PostgreSQL queries & server data functions for:
 * - #35 Explicit private friend sharing grants (owner-only grant/list/revoke, friend visibility)
 * - #37 Creator analytics & verified player ratings
 *
 * Security invariants:
 * - Actor ID always comes from the server-verified Neon Auth session, never request params.
 * - Never returns source_text, storage_key, or cartridge artifact paths.
 * - Expired grants (expires_at <= clock_timestamp()) are excluded in SQL.
 * - Owners cannot rate their own games.
 */

import { neon } from '@neondatabase/serverless';
import { isGameUuid } from '@slopboy/catalog';
import { PLATFORM_OWNER_ID } from './game-ownership.ts';
import {
  MAX_SHARES_PER_GAME,
  maskEmail,
  type ShareGrantInput,
  type ShareGrantType,
} from './community-contracts.ts';

function database() {
  const url = process.env.DATABASE_URL;
  if (!url) throw Error('DATABASE_UNAVAILABLE');
  return neon(url);
}

/**
 * Fallback read for `/games/[gameId]` when the signed-in user is neither owner nor guest
 * of a public game, but holds an explicit, non-expired `game_access` grant.
 */
export const READ_SHARED_VISIBLE_GAME_SQL = [
  'SELECT g.id::text AS id, g.title, g.tagline, g.description, g.genre,',
  '  g.visibility, g.status, g.created_at::text AS cursor_created_at,',
  `  CASE WHEN g.owner_id = '${PLATFORM_OWNER_ID}'::uuid THEN 'platform' ELSE 'user' END AS owner_kind,`,
  '  g.updated_at::text AS updated_at,',
  '  COALESCE(p.id, d.id)::text AS revision_id,',
  '  COALESCE(p.engine_id, d.engine_id) AS engine_id,',
  '  COALESCE(p.engine_version, d.engine_version) AS engine_version,',
  '  COALESCE(p.device_profile, d.device_profile) AS device_profile,',
  '  COALESCE(p.status, d.status) AS revision_status,',
  '  false AS is_owner,',
  '  ga.grant_type AS access_grant',
  'FROM public.games g',
  'JOIN public.game_access ga ON ga.game_id = g.id AND ga.user_id = $2::uuid',
  '  AND (ga.expires_at IS NULL OR ga.expires_at > clock_timestamp())',
  "JOIN public.users u ON u.id = $2::uuid AND u.role <> 'system'",
  'LEFT JOIN public.game_revisions p ON p.id = g.current_published_revision_id',
  "  AND p.game_id = g.id AND p.status = 'published'",
  'LEFT JOIN LATERAL (',
  '  SELECT r.id, r.engine_id, r.engine_version, r.device_profile, r.status',
  '  FROM public.game_revisions r WHERE r.game_id = g.id',
  '  ORDER BY r.revision_number DESC, r.id DESC LIMIT 1',
  ') d ON TRUE',
  'WHERE g.id = $1::uuid',
  'LIMIT 1',
].join('\n');

export const LIST_SHARED_WITH_ME_SQL = [
  'SELECT g.id::text AS id, g.title, g.tagline, g.genre, g.status, g.visibility,',
  '  owner.display_name AS owner_name, ga.grant_type, ga.created_at::text AS granted_at,',
  '  ga.expires_at::text AS expires_at',
  'FROM public.game_access ga',
  'JOIN public.games g ON g.id = ga.game_id',
  'JOIN public.users owner ON owner.id = g.owner_id',
  "JOIN public.users viewer ON viewer.id = $1::uuid AND viewer.role <> 'system'",
  'WHERE ga.user_id = $1::uuid',
  '  AND g.owner_id <> $1::uuid',
  '  AND (ga.expires_at IS NULL OR ga.expires_at > clock_timestamp())',
  'ORDER BY ga.created_at DESC, g.id DESC LIMIT 50',
].join('\n');

export const LIST_GAME_SHARES_SQL = [
  'SELECT ga.user_id::text AS user_id, recipient.display_name, recipient.email,',
  '  ga.grant_type, ga.created_at::text AS created_at, ga.expires_at::text AS expires_at',
  'FROM public.games g',
  `JOIN public.users actor ON actor.id = $1::uuid AND actor.role <> 'system' AND actor.id <> '${PLATFORM_OWNER_ID}'::uuid`,
  'JOIN public.game_access ga ON ga.game_id = g.id',
  'JOIN public.users recipient ON recipient.id = ga.user_id',
  'WHERE g.id = $2::uuid',
  `  AND ((g.owner_id = actor.id AND g.owner_id <> '${PLATFORM_OWNER_ID}'::uuid) OR (g.owner_id = '${PLATFORM_OWNER_ID}'::uuid AND actor.role = 'admin'))`,
  '  AND (ga.expires_at IS NULL OR ga.expires_at > clock_timestamp())',
  'ORDER BY ga.created_at DESC LIMIT 60',
].join('\n');

export const GRANT_GAME_ACCESS_SQL = `
WITH actor AS (
  SELECT id, role FROM public.users
  WHERE id = $1::uuid AND role <> 'system' AND id <> $2::uuid
),
owned_game AS (
  SELECT g.id, g.owner_id FROM public.games g, actor
  WHERE g.id = $3::uuid
    AND ((g.owner_id = actor.id AND g.owner_id <> $2::uuid) OR (g.owner_id = $2::uuid AND actor.role = 'admin'))
),
recipient AS (
  SELECT u.id, u.display_name, u.email FROM public.users u, owned_game
  WHERE lower(u.email) = lower($4)
    AND u.role <> 'system'
    AND u.id <> $2::uuid
    AND u.id <> owned_game.owner_id
    AND u.id <> $1::uuid
  LIMIT 1
),
active_count AS (
  SELECT count(*)::int AS cnt
  FROM public.game_access ga, owned_game
  WHERE ga.game_id = owned_game.id
    AND (ga.expires_at IS NULL OR ga.expires_at > clock_timestamp())
),
upserted AS (
  INSERT INTO public.game_access (game_id, user_id, grant_type, granted_by, expires_at)
  SELECT owned_game.id, recipient.id, $5, $1::uuid,
    CASE WHEN $6::int IS NULL THEN NULL ELSE clock_timestamp() + make_interval(days => $6::int) END
  FROM owned_game, recipient, active_count
  WHERE active_count.cnt < $7::int
     OR EXISTS (SELECT 1 FROM public.game_access ex WHERE ex.game_id = owned_game.id AND ex.user_id = recipient.id)
  ON CONFLICT (game_id, user_id) DO UPDATE
    SET grant_type = EXCLUDED.grant_type,
        granted_by = EXCLUDED.granted_by,
        expires_at = EXCLUDED.expires_at,
        created_at = clock_timestamp()
  RETURNING game_id, user_id, grant_type, created_at, expires_at
),
audited AS (
  INSERT INTO public.audit_events (actor_id, action, target_type, target_id, metadata)
  SELECT $1::uuid, 'game_access.granted', 'access', upserted.game_id,
    jsonb_build_object('recipient_id', upserted.user_id, 'grant_type', upserted.grant_type, 'expires_at', upserted.expires_at)
  FROM upserted
  RETURNING target_id
)
SELECT
  (SELECT count(*)::int FROM owned_game) AS has_game,
  (SELECT count(*)::int FROM recipient) AS has_recipient,
  (SELECT cnt FROM active_count) AS active_count,
  u.user_id::text AS user_id,
  r.display_name,
  r.email,
  u.grant_type,
  u.created_at::text AS created_at,
  u.expires_at::text AS expires_at
FROM (SELECT 1) AS anchor
LEFT JOIN upserted u ON TRUE
LEFT JOIN recipient r ON r.id = u.user_id
LEFT JOIN audited a ON a.target_id = u.game_id
`;

export const REVOKE_GAME_ACCESS_SQL = `
WITH actor AS (
  SELECT id, role FROM public.users
  WHERE id = $1::uuid AND role <> 'system' AND id <> $2::uuid
),
owned_game AS (
  SELECT g.id FROM public.games g, actor
  WHERE g.id = $3::uuid
    AND ((g.owner_id = actor.id AND g.owner_id <> $2::uuid) OR (g.owner_id = $2::uuid AND actor.role = 'admin'))
),
removed AS (
  DELETE FROM public.game_access ga
  USING owned_game
  WHERE ga.game_id = owned_game.id AND ga.user_id = $4::uuid
  RETURNING ga.game_id, ga.user_id
),
audited AS (
  INSERT INTO public.audit_events (actor_id, action, target_type, target_id, metadata)
  SELECT $1::uuid, 'game_access.revoked', 'access', removed.game_id,
    jsonb_build_object('recipient_id', removed.user_id)
  FROM removed
  RETURNING target_id
)
SELECT
  (SELECT count(*)::int FROM owned_game) AS has_game,
  (SELECT count(*)::int FROM removed) AS removed_count
`;

export const READ_GAME_RATINGS_SQL = `
WITH visible AS (
  SELECT g.id, g.owner_id, g.visibility, g.status
  FROM public.games g
  LEFT JOIN public.game_revisions p ON p.id = g.current_published_revision_id
    AND p.game_id = g.id AND p.status = 'published'
  WHERE g.id = $1::uuid AND (
    (g.visibility = 'public' AND g.status = 'published' AND p.status = 'published')
    OR ($2::uuid IS NOT NULL AND g.owner_id = $2::uuid AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = $2::uuid))
    OR ($2::uuid IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.game_access ga
      JOIN public.users u ON u.id = $2::uuid AND u.role <> 'system'
      WHERE ga.game_id = g.id AND ga.user_id = $2::uuid
        AND (ga.expires_at IS NULL OR ga.expires_at > clock_timestamp())
    ))
  )
  LIMIT 1
)
SELECT
  v.id::text AS game_id,
  (v.owner_id = $2::uuid) AS is_owner,
  COALESCE(ROUND(AVG(r.rating)::numeric, 2)::float8, 0) AS average_rating,
  COUNT(r.id)::int AS rating_count,
  (SELECT ur.rating::int FROM public.game_ratings ur WHERE ur.game_id = v.id AND ur.user_id = $2::uuid LIMIT 1) AS user_rating,
  COALESCE(ps.play_count, 0)::bigint AS play_count,
  COALESCE(ps.total_playtime_ms, 0)::bigint AS total_playtime_ms,
  (SELECT COUNT(*)::int FROM public.user_library ul WHERE ul.game_id = v.id) AS library_count
FROM visible v
LEFT JOIN public.game_ratings r ON r.game_id = v.id
LEFT JOIN public.game_play_stats ps ON ps.game_id = v.id
GROUP BY v.id, v.owner_id, ps.play_count, ps.total_playtime_ms
`;

export const UPSERT_GAME_RATING_SQL = `
WITH eligible AS (
  SELECT g.id AS game_id, u.id AS user_id
  FROM public.games g
  JOIN public.users u ON u.id = $2::uuid AND u.role <> 'system' AND u.id <> $4::uuid
  LEFT JOIN public.game_revisions p ON p.id = g.current_published_revision_id
    AND p.game_id = g.id AND p.status = 'published'
  WHERE g.id = $1::uuid
    AND g.owner_id <> u.id
    AND (
      (g.visibility = 'public' AND g.status = 'published' AND p.status = 'published')
      OR EXISTS (
        SELECT 1 FROM public.game_access ga
        WHERE ga.game_id = g.id AND ga.user_id = u.id
          AND (ga.expires_at IS NULL OR ga.expires_at > clock_timestamp())
      )
    )
  LIMIT 1
),
saved AS (
  INSERT INTO public.game_ratings (game_id, user_id, rating)
  SELECT eligible.game_id, eligible.user_id, $3::smallint
  FROM eligible
  ON CONFLICT (game_id, user_id) DO UPDATE
    SET rating = EXCLUDED.rating, updated_at = clock_timestamp()
  RETURNING game_id, rating
)
SELECT game_id::text AS game_id, rating::int AS rating FROM saved
`;

export const DELETE_GAME_RATING_SQL = `
DELETE FROM public.game_ratings
WHERE game_id = $1::uuid AND user_id = $2::uuid
RETURNING game_id::text AS game_id
`;

export const RECORD_PLAY_EVENT_SQL = `
WITH visible AS (
  SELECT g.id
  FROM public.games g
  LEFT JOIN public.game_revisions p ON p.id = g.current_published_revision_id
    AND p.game_id = g.id AND p.status = 'published'
  WHERE g.id = $1::uuid AND (
    (g.visibility = 'public' AND g.status = 'published' AND p.status = 'published')
    OR ($2::uuid IS NOT NULL AND g.owner_id = $2::uuid)
    OR ($2::uuid IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.game_access ga
      WHERE ga.game_id = g.id AND ga.user_id = $2::uuid
        AND (ga.expires_at IS NULL OR ga.expires_at > clock_timestamp())
    ))
  )
  LIMIT 1
),
bumped AS (
  INSERT INTO public.game_play_stats (game_id, play_count, total_playtime_ms, last_played_at, updated_at)
  SELECT visible.id, 1, $3::bigint, clock_timestamp(), clock_timestamp()
  FROM visible
  ON CONFLICT (game_id) DO UPDATE
    SET play_count = public.game_play_stats.play_count + 1,
        total_playtime_ms = public.game_play_stats.total_playtime_ms + EXCLUDED.total_playtime_ms,
        last_played_at = clock_timestamp(),
        updated_at = clock_timestamp()
  RETURNING game_id, play_count, total_playtime_ms
)
SELECT game_id::text AS game_id, play_count::text AS play_count, total_playtime_ms::text AS total_playtime_ms
FROM bumped
`;

export const READ_OWNER_GAME_STATS_SQL = `
WITH actor AS (
  SELECT id, role FROM public.users
  WHERE id = $1::uuid AND role <> 'system' AND id <> $2::uuid
),
owned AS (
  SELECT g.id, g.status, g.visibility
  FROM public.games g, actor
  WHERE g.id = $3::uuid
    AND ((g.owner_id = actor.id AND g.owner_id <> $2::uuid) OR (g.owner_id = $2::uuid AND actor.role = 'admin'))
  LIMIT 1
)
SELECT
  o.id::text AS game_id,
  o.status,
  o.visibility,
  COALESCE(ps.play_count, 0)::text AS play_count,
  COALESCE(ps.total_playtime_ms, 0)::text AS total_playtime_ms,
  ps.last_played_at::text AS last_played_at,
  (SELECT COUNT(*)::int FROM public.user_library ul WHERE ul.game_id = o.id) AS library_adds,
  (SELECT COALESCE(ROUND(AVG(r.rating)::numeric, 2)::float8, 0) FROM public.game_ratings r WHERE r.game_id = o.id) AS average_rating,
  (SELECT COUNT(*)::int FROM public.game_ratings r WHERE r.game_id = o.id) AS rating_count,
  (SELECT COUNT(*)::int FROM public.game_access ga
   WHERE ga.game_id = o.id AND (ga.expires_at IS NULL OR ga.expires_at > clock_timestamp())) AS active_shares,
  (SELECT COUNT(*)::int FROM public.game_reports rep
   WHERE rep.game_id = o.id AND rep.status IN ('open', 'reviewing')) AS open_reports,
  (SELECT mr.decision FROM public.moderation_reviews mr
   WHERE mr.game_id = o.id ORDER BY mr.created_at DESC LIMIT 1) AS last_review_decision,
  (SELECT mr.reason FROM public.moderation_reviews mr
   WHERE mr.game_id = o.id ORDER BY mr.created_at DESC LIMIT 1) AS last_review_reason,
  (SELECT mr.created_at::text FROM public.moderation_reviews mr
   WHERE mr.game_id = o.id ORDER BY mr.created_at DESC LIMIT 1) AS last_review_at
FROM owned o
LEFT JOIN public.game_play_stats ps ON ps.game_id = o.id
`;

export interface GameShareItem {
  readonly userId: string;
  readonly displayName: string;
  readonly maskedEmail: string;
  readonly grantType: ShareGrantType;
  readonly createdAt: string;
  readonly expiresAt: string | null;
}

export interface SharedWithMeGame {
  readonly id: string;
  readonly title: string;
  readonly tagline: string | null;
  readonly genre: string;
  readonly status: string;
  readonly visibility: string;
  readonly ownerName: string;
  readonly grantType: ShareGrantType;
  readonly grantedAt: string;
  readonly expiresAt: string | null;
}

export interface GameRatingSummary {
  readonly gameId: string;
  readonly isOwner: boolean;
  readonly averageRating: number;
  readonly ratingCount: number;
  readonly userRating: number | null;
  readonly playCount: number;
  readonly totalPlaytimeMs: number;
  readonly libraryCount: number;
}

export interface OwnerGameStats {
  readonly gameId: string;
  readonly status: string;
  readonly visibility: string;
  readonly playCount: number;
  readonly totalPlaytimeMs: number;
  readonly lastPlayedAt: string | null;
  readonly libraryAdds: number;
  readonly averageRating: number;
  readonly ratingCount: number;
  readonly activeShares: number;
  readonly openReports: number;
  readonly lastReview: {
    readonly decision: string;
    readonly reason: string | null;
    readonly createdAt: string;
  } | null;
}

export async function listGameShares(
  actorId: string,
  gameId: string,
): Promise<readonly GameShareItem[] | null> {
  if (!isGameUuid(gameId)) return null;
  const sql = database();
  // First verify the actor owns the game so empty list [] is distinct from 404.
  const ownerCheck = await sql`
    SELECT g.id FROM public.games g
    JOIN public.users actor ON actor.id = ${actorId}::uuid
    WHERE g.id = ${gameId}::uuid AND actor.role <> 'system' AND actor.id <> ${PLATFORM_OWNER_ID}::uuid
      AND ((g.owner_id = actor.id AND g.owner_id <> ${PLATFORM_OWNER_ID}::uuid)
        OR (g.owner_id = ${PLATFORM_OWNER_ID}::uuid AND actor.role = 'admin'))
    LIMIT 1
  `;
  if (!ownerCheck.length) return null;

  const rows = await sql.query(LIST_GAME_SHARES_SQL, [actorId, gameId]);
  return rows.map((row) => ({
    userId: String(row.user_id),
    displayName: String(row.display_name),
    maskedEmail: maskEmail(typeof row.email === 'string' ? row.email : null),
    grantType: String(row.grant_type) as ShareGrantType,
    createdAt: String(row.created_at),
    expiresAt: typeof row.expires_at === 'string' ? row.expires_at : null,
  }));
}

export async function grantGameAccess(
  actorId: string,
  gameId: string,
  input: ShareGrantInput,
): Promise<
  | { readonly ok: true; readonly share: GameShareItem }
  | { readonly ok: false; readonly reason: 'NOT_FOUND' | 'RECIPIENT_UNAVAILABLE' | 'QUOTA_EXCEEDED' }
> {
  if (!isGameUuid(gameId)) return { ok: false, reason: 'NOT_FOUND' };
  const sql = database();
  const rows = await sql.query(GRANT_GAME_ACCESS_SQL, [
    actorId,
    PLATFORM_OWNER_ID,
    gameId,
    input.email,
    input.grantType,
    input.expiresInDays,
    MAX_SHARES_PER_GAME,
  ]);
  const row = rows[0] as Record<string, unknown> | undefined;
  if (!row || Number(row.has_game) !== 1) return { ok: false, reason: 'NOT_FOUND' };
  if (Number(row.has_recipient) !== 1) return { ok: false, reason: 'RECIPIENT_UNAVAILABLE' };
  if (typeof row.user_id !== 'string') return { ok: false, reason: 'QUOTA_EXCEEDED' };

  return {
    ok: true,
    share: {
      userId: row.user_id,
      displayName: String(row.display_name),
      maskedEmail: maskEmail(typeof row.email === 'string' ? row.email : null),
      grantType: String(row.grant_type) as ShareGrantType,
      createdAt: String(row.created_at),
      expiresAt: typeof row.expires_at === 'string' ? row.expires_at : null,
    },
  };
}

export async function revokeGameAccess(
  actorId: string,
  gameId: string,
  recipientUserId: string,
): Promise<'revoked' | 'not_found'> {
  if (!isGameUuid(gameId) || !isGameUuid(recipientUserId)) return 'not_found';
  const sql = database();
  const rows = await sql.query(REVOKE_GAME_ACCESS_SQL, [
    actorId,
    PLATFORM_OWNER_ID,
    gameId,
    recipientUserId,
  ]);
  const row = rows[0] as Record<string, unknown> | undefined;
  if (!row || Number(row.has_game) !== 1 || Number(row.removed_count) < 1) return 'not_found';
  return 'revoked';
}

export async function listSharedWithMeGames(actorId: string): Promise<readonly SharedWithMeGame[]> {
  const sql = database();
  const rows = await sql.query(LIST_SHARED_WITH_ME_SQL, [actorId]);
  return rows.map((row) => ({
    id: String(row.id),
    title: String(row.title),
    tagline: typeof row.tagline === 'string' ? row.tagline : null,
    genre: String(row.genre),
    status: String(row.status),
    visibility: String(row.visibility),
    ownerName: String(row.owner_name),
    grantType: String(row.grant_type) as ShareGrantType,
    grantedAt: String(row.granted_at),
    expiresAt: typeof row.expires_at === 'string' ? row.expires_at : null,
  }));
}

export async function readGameRatings(
  gameId: string,
  subjectId: string | null,
): Promise<GameRatingSummary | null> {
  if (!isGameUuid(gameId)) return null;
  const sql = database();
  const rows = await sql.query(READ_GAME_RATINGS_SQL, [gameId, subjectId]);
  const row = rows[0] as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    gameId: String(row.game_id),
    isOwner: row.is_owner === true,
    averageRating: Number(row.average_rating ?? 0),
    ratingCount: Number(row.rating_count ?? 0),
    userRating: typeof row.user_rating === 'number' ? row.user_rating : null,
    playCount: Number(row.play_count ?? 0),
    totalPlaytimeMs: Number(row.total_playtime_ms ?? 0),
    libraryCount: Number(row.library_count ?? 0),
  };
}

export async function upsertGameRating(
  gameId: string,
  actorId: string,
  rating: number,
): Promise<boolean> {
  if (!isGameUuid(gameId)) return false;
  const sql = database();
  const rows = await sql.query(UPSERT_GAME_RATING_SQL, [
    gameId,
    actorId,
    rating,
    PLATFORM_OWNER_ID,
  ]);
  return rows.length > 0;
}

export async function deleteGameRating(gameId: string, actorId: string): Promise<boolean> {
  if (!isGameUuid(gameId)) return false;
  const sql = database();
  const rows = await sql.query(DELETE_GAME_RATING_SQL, [gameId, actorId]);
  return rows.length > 0;
}

export async function recordGamePlayEvent(
  gameId: string,
  subjectId: string | null,
  durationMs: number,
): Promise<{ readonly playCount: number; readonly totalPlaytimeMs: number } | null> {
  if (!isGameUuid(gameId)) return null;
  const sql = database();
  const rows = await sql.query(RECORD_PLAY_EVENT_SQL, [gameId, subjectId, durationMs]);
  const row = rows[0] as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    playCount: Number(row.play_count ?? 0),
    totalPlaytimeMs: Number(row.total_playtime_ms ?? 0),
  };
}

export async function readOwnerGameStats(
  actorId: string,
  gameId: string,
): Promise<OwnerGameStats | null> {
  if (!isGameUuid(gameId)) return null;
  const sql = database();
  const rows = await sql.query(READ_OWNER_GAME_STATS_SQL, [actorId, PLATFORM_OWNER_ID, gameId]);
  const row = rows[0] as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    gameId: String(row.game_id),
    status: String(row.status),
    visibility: String(row.visibility),
    playCount: Number(row.play_count ?? 0),
    totalPlaytimeMs: Number(row.total_playtime_ms ?? 0),
    lastPlayedAt: typeof row.last_played_at === 'string' ? row.last_played_at : null,
    libraryAdds: Number(row.library_adds ?? 0),
    averageRating: Number(row.average_rating ?? 0),
    ratingCount: Number(row.rating_count ?? 0),
    activeShares: Number(row.active_shares ?? 0),
    openReports: Number(row.open_reports ?? 0),
    lastReview:
      typeof row.last_review_decision === 'string' && typeof row.last_review_at === 'string'
        ? {
            decision: row.last_review_decision,
            reason: typeof row.last_review_reason === 'string' ? row.last_review_reason : null,
            createdAt: row.last_review_at,
          }
        : null,
  };
}
