import {neon} from '@neondatabase/serverless';
import {isGameUuid} from '@slopboy/catalog';
import {verifyPrivateSourceBundle} from '@slopboy/cartridge/isolated-builder';
import {
  PrivateSourceBuildProviderError,
  runPrivateSourceBuild,
} from '@/server/private-source-build';
import {PRIVATE_SOURCE_TEMPLATE} from '@slopboy/cartridge/private-source-template';
import {currentSubject} from '@/lib/auth/server';
import {privateHeaders} from '@/server/private-source-request';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const json = (body: object, status = 200) =>
  Response.json(body, {headers: privateHeaders, status});

const READ_LATEST_OWNED_SOURCE_SQL = `SELECT d.id AS revision_id, d.language, d.source_text, g.title
FROM public.game_source_drafts d
JOIN public.games g ON g.id = d.game_id
JOIN public.users u ON u.id = g.owner_id
WHERE g.owner_id = $1::uuid AND g.id = $2::uuid
  AND g.visibility = 'private' AND g.status = 'draft' AND u.role <> 'system'
ORDER BY d.created_at DESC, d.id DESC
LIMIT 1`;

const READ_SPECIFIC_OWNED_SOURCE_SQL = `SELECT d.id AS revision_id, d.language, d.source_text, g.title
FROM public.game_source_drafts d
JOIN public.games g ON g.id = d.game_id
JOIN public.users u ON u.id = g.owner_id
WHERE g.owner_id = $1::uuid AND g.id = $2::uuid AND d.id = $3::uuid
  AND g.visibility = 'private' AND g.status = 'draft' AND u.role <> 'system'
LIMIT 1`;

type OwnedSourceRow = {
  revision_id: string;
  language: string;
  source_text: string;
  title: string;
};

/**
 * Owner-only static build endpoint for private AI source drafts (#32).
 * Never executes creator code in the server/DB process; returns a deterministic
 * transpiled bundle that can only run inside the client opaque-origin iframe sandbox.
 */
export async function GET(
  request: Request,
  {params}: {params: Promise<{gameId: string}>},
) {
  const actor = await currentSubject();
  if (!actor) return json({error: 'UNAUTHENTICATED'}, 401);
  if (!actor.emailVerified) return json({error: 'FORBIDDEN'}, 403);

  const {gameId} = await params;
  if (!isGameUuid(gameId)) return json({error: 'NOT_FOUND'}, 404);

  const revisionParam = new URL(request.url).searchParams.get('revision');
  if (revisionParam !== null && !isGameUuid(revisionParam)) {
    return json({error: 'NOT_FOUND'}, 404);
  }

  const connection = process.env.DATABASE_URL;
  if (!connection) return json({error: 'DATABASE_UNAVAILABLE'}, 503);

  try {
    const sql = neon(connection);
    const rows = (revisionParam
      ? await sql.query(READ_SPECIFIC_OWNED_SOURCE_SQL, [actor.id, gameId, revisionParam])
      : await sql.query(READ_LATEST_OWNED_SOURCE_SQL, [actor.id, gameId])) as OwnedSourceRow[];
    const row = rows[0];
    if (!row) return json({error: 'NOT_FOUND'}, 404);

    const built = await runPrivateSourceBuild({
      engine: PRIVATE_SOURCE_TEMPLATE.id,
      version: PRIVATE_SOURCE_TEMPLATE.version,
      language: row.language,
      source: row.source_text,
    });

    if (built.status !== 'ready') {
      const httpStatus =
        built.code === 'TIMEOUT' ? 504 : built.code === 'CRASH' ? 500 : 422;
      return json(
        {
          status: 'failed',
          buildState: built.state,
          transitions: built.transitions,
          durationMs: built.durationMs,
          gameId,
          revisionId: row.revision_id,
          title: row.title,
          code: built.code,
          diagnostics: built.diagnostics,
        },
        httpStatus,
      );
    }

    if (!verifyPrivateSourceBundle(built.bundle)) {
      return json(
        {
          status: 'failed',
          buildState: 'failed',
          transitions: built.transitions,
          durationMs: built.durationMs,
          gameId,
          revisionId: row.revision_id,
          title: row.title,
          code: 'CRASH',
          diagnostics: [{message: 'Compiled bundle integrity check failed.'}],
        },
        500,
      );
    }

    return json({
      status: 'ready',
      buildState: built.state,
      transitions: built.transitions,
      durationMs: built.durationMs,
      gameId,
      revisionId: row.revision_id,
      title: row.title,
      bundle: built.bundle,
    });
  } catch (error) {
    if (error instanceof PrivateSourceBuildProviderError) {
      return json({
        error: error.code === 'BUSY' ? 'BUILD_PROVIDER_BUSY' : 'BUILD_PROVIDER_UNAVAILABLE',
        ...(error.retryAfterSeconds ? {retryAfterSeconds: error.retryAfterSeconds} : {}),
      }, error.status);
    }
    return json({error: 'DATABASE_UNAVAILABLE'}, 503);
  }
}
