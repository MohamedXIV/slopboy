import { NextRequest, NextResponse } from 'next/server';
import { isGameUuid } from '@slopboy/catalog';
import { currentSubject } from '../../../../../lib/auth/server';
import { databaseConfigured, readProfile } from '../../../../../lib/auth/database';
import { sameOriginMutation } from '../../../../../lib/auth/auth-contract';
import { readBoundedJson } from '../../../../../server/bounded-json';
import { canManagePlatformGames } from '../../../../../server/game-ownership';
import { parseModerationDecisionInput } from '../../../../../server/community-contracts';
import { applyAdminModerationDecision } from '../../../../../server/moderation-queries';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const headers = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
};
const err = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

/** Admin-only audited moderation decision endpoint: approve, reject, unpublish, archive (#38). */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ gameId: string }> },
) {
  if (
    !sameOriginMutation(
      request.headers.get('origin'),
      request.url,
      request.headers.get('sec-fetch-site'),
      request.headers.get('host'),
    )
  ) {
    return err('INVALID_ORIGIN', 403);
  }
  const subject = await currentSubject();
  if (!subject) return err('UNAUTHENTICATED', 401);
  if (!subject.emailVerified) return err('FORBIDDEN', 403);
  if (!databaseConfigured()) return err('DATABASE_UNAVAILABLE', 503);

  const { gameId } = await params;
  if (!isGameUuid(gameId)) return err('NOT_FOUND', 404);

  let body: unknown;
  try {
    body = await readBoundedJson(request, 2048);
  } catch {
    return err('INVALID_INPUT', 400);
  }
  const parsed = parseModerationDecisionInput(body);
  if (!parsed) return err('INVALID_INPUT', 400);

  try {
    const profile = await readProfile(subject);
    if (!canManagePlatformGames(profile)) return err('FORBIDDEN', 403);
    const updated = await applyAdminModerationDecision(subject.id, gameId, parsed);
    if (!updated) return err('NOT_FOUND', 404);
    return NextResponse.json({ game: updated }, { headers });
  } catch {
    return err('DATABASE_UNAVAILABLE', 503);
  }
}
