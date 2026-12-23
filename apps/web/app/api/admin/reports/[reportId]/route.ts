import { NextRequest, NextResponse } from 'next/server';
import { isGameUuid } from '@slopboy/catalog';
import { currentSubject } from '../../../../../lib/auth/server';
import { databaseConfigured, readProfile } from '../../../../../lib/auth/database';
import { sameOriginMutation } from '../../../../../lib/auth/auth-contract';
import { readBoundedJson } from '../../../../../server/bounded-json';
import { canManagePlatformGames } from '../../../../../server/game-ownership';
import { parseReportResolutionInput } from '../../../../../server/community-contracts';
import { resolveAdminReport } from '../../../../../server/moderation-queries';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const headers = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
};
const err = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

/** Admin-only audited report triage and optional game unpublish (#39). */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ reportId: string }> },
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

  const { reportId } = await params;
  if (!isGameUuid(reportId)) return err('NOT_FOUND', 404);

  let body: unknown;
  try {
    body = await readBoundedJson(request, 2048);
  } catch {
    return err('INVALID_INPUT', 400);
  }
  const parsed = parseReportResolutionInput(body);
  if (!parsed) return err('INVALID_INPUT', 400);

  try {
    const profile = await readProfile(subject);
    if (!canManagePlatformGames(profile)) return err('FORBIDDEN', 403);
    const updated = await resolveAdminReport(subject.id, reportId, parsed);
    if (!updated) return err('NOT_FOUND', 404);
    return NextResponse.json({ report: updated }, { headers });
  } catch {
    return err('DATABASE_UNAVAILABLE', 503);
  }
}
