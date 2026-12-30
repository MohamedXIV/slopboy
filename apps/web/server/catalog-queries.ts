import {PLATFORM_OWNER_ID} from './game-ownership.ts';

/** Fixed, parameterized SQL. Review/visibility predicates are part of the query,
 * not post-processing of rows that might contain private game metadata. */
export const LIST_PUBLIC_GAMES_SQL=[
  "SELECT g.id::text AS id, g.title,g.tagline,g.description,g.genre,",
  "g.visibility,g.status,g.created_at::text AS cursor_created_at,",
  `CASE WHEN g.owner_id='${PLATFORM_OWNER_ID}'::uuid THEN 'platform' ELSE 'user' END AS owner_kind,`,
  "g.updated_at::text AS updated_at,r.id::text AS revision_id,",
  "r.engine_id,r.engine_version,r.device_profile",
  "FROM public.games g",
  "JOIN public.game_revisions r ON r.id=g.current_published_revision_id AND r.game_id=g.id",
  "WHERE g.visibility='public' AND g.status='published' AND r.status='published'",
  "AND ($1::timestamptz IS NULL OR (g.created_at,g.id)<($1::timestamptz,$2::uuid))",
  "ORDER BY g.created_at DESC,g.id DESC LIMIT $3::int"
].join('\n');

export const LIST_PUBLIC_GAME_STATS_SQL=[
  "SELECT g.id::text AS game_id,",
  "  COALESCE(rt.average_rating,0)::float8 AS average_rating,",
  "  COALESCE(rt.rating_count,0)::int AS rating_count,",
  "  ur.rating::int AS user_rating,",
  "  COALESCE(ps.play_count,0)::bigint AS play_count,",
  "  COALESCE(ps.total_playtime_ms,0)::bigint AS total_playtime_ms",
  "FROM unnest(string_to_array($1::text,',')::uuid[]) AS g(id)",
  "LEFT JOIN LATERAL (",
  "  SELECT ROUND(AVG(gr.rating)::numeric,2)::float8 AS average_rating, COUNT(gr.id)::int AS rating_count",
  "  FROM public.game_ratings gr WHERE gr.game_id=g.id",
  ") rt ON TRUE",
  "LEFT JOIN public.game_ratings ur ON ur.game_id=g.id AND $2::uuid IS NOT NULL AND ur.user_id=$2::uuid",
  "LEFT JOIN public.game_play_stats ps ON ps.game_id=g.id"
].join('\n');

/** A verified owner may inspect its own *latest* draft revision metadata.
 * Guests/strangers see only the public, reviewed revision. No artifact
 * references, manifests or executable source leave this metadata query.
 * We never trust a client-supplied owner ID: $2 is the server-authenticated
 * subject, and the same owner predicate gates both row and draft join.
 */
export const READ_VISIBLE_GAME_SQL=[
  "SELECT g.id::text AS id,g.title,g.tagline,g.description,g.genre,",
  "g.visibility,g.status,g.created_at::text AS cursor_created_at,",
  `CASE WHEN g.owner_id='${PLATFORM_OWNER_ID}'::uuid THEN 'platform' ELSE 'user' END AS owner_kind,`,
  "g.updated_at::text AS updated_at,",
  "COALESCE(d.id,p.id)::text AS revision_id,",
  "COALESCE(d.engine_id,p.engine_id) AS engine_id,",
  "COALESCE(d.engine_version,p.engine_version) AS engine_version,",
  "COALESCE(d.device_profile,p.device_profile) AS device_profile,",
  "COALESCE(d.status,p.status) AS revision_status,",
  "(g.owner_id=$2::uuid) AS is_owner",
  "FROM public.games g",
  "LEFT JOIN public.game_revisions p ON p.id=g.current_published_revision_id",
  "  AND p.game_id=g.id AND p.status='published'",
  "LEFT JOIN LATERAL (",
  "  SELECT r.id,r.engine_id,r.engine_version,r.device_profile,r.status",
  "  FROM public.game_revisions r",
  "  WHERE r.game_id=g.id AND g.owner_id=$2::uuid",
  "    AND EXISTS (SELECT 1 FROM public.users u WHERE u.id=$2::uuid)",
  "  ORDER BY r.revision_number DESC,r.id DESC LIMIT 1",
  ") d ON TRUE",
  "WHERE g.id=$1::uuid AND (",
  "  (g.visibility='public' AND g.status='published' AND p.status='published')",
  "  OR (g.owner_id=$2::uuid AND EXISTS (SELECT 1 FROM public.users u WHERE u.id=$2::uuid))",
  ") LIMIT 1"
].join('\n');
