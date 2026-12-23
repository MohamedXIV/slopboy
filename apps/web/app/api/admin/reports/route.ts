import { NextRequest, NextResponse } from 'next/server';
import { currentSubject } from '../../../../lib/auth/server';
import { databaseConfigured, readProfile } from '../../../../lib/auth/database';
import { canManagePlatformGames } from '../../../../server/game-ownership';
import { listAdminReports } from '../../../../server/moderation-queries';
import type { ReportStatus } from '../../../../server/community-contracts';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const headers = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
};
const err = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

const ALLOWED_STATUSES = new Set(['all', 'open', 'reviewing', 'resolved', 'dismissed']);

/** Admin-only user reports inbox (#39). */
export async function GET(request: NextRequest) {
  const subject = await currentSubject();
  if (!subject) return err('UNAUTHENTICATED', 401);
  if (!subject.emailVerified) return err('FORBIDDEN', 403);
  if (!databaseConfigured()) return err('DATABASE_UNAVAILABLE', 503);

  const rawStatus = request.nextUrl.searchParams.get('status') ?? 'all';
  if (!ALLOWED_STATUSES.has(rawStatus)) return err('INVALID_INPUT', 400);

  try {
    const profile = await readProfile(subject);
    if (!canManagePlatformGames(profile)) return err('FORBIDDEN', 403);
    const reports = await listAdminReports(subject.id, rawStatus as 'all' | ReportStatus);
    return NextResponse.json({ reports }, { headers });
  } catch {
    return err('DATABASE_UNAVAILABLE', 503);
  }
}
