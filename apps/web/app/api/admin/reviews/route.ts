import { NextRequest, NextResponse } from 'next/server';
import { currentSubject } from '../../../../lib/auth/server';
import { databaseConfigured, readProfile } from '../../../../lib/auth/database';
import { canManagePlatformGames } from '../../../../server/game-ownership';
import { listAdminReviewQueue } from '../../../../server/moderation-queries';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const headers = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
};
const err = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

const ALLOWED_FILTERS = new Set(['all', 'review_pending', 'published', 'archived']);

/** Admin-only publication review queue (#38). */
export async function GET(request: NextRequest) {
  const subject = await currentSubject();
  if (!subject) return err('UNAUTHENTICATED', 401);
  if (!subject.emailVerified) return err('FORBIDDEN', 403);
  if (!databaseConfigured()) return err('DATABASE_UNAVAILABLE', 503);

  const rawStatus = request.nextUrl.searchParams.get('status') ?? 'all';
  if (!ALLOWED_FILTERS.has(rawStatus)) return err('INVALID_INPUT', 400);

  try {
    const profile = await readProfile(subject);
    if (!canManagePlatformGames(profile)) return err('FORBIDDEN', 403);
    const games = await listAdminReviewQueue(
      subject.id,
      rawStatus as 'all' | 'review_pending' | 'published' | 'archived',
    );
    return NextResponse.json({ games }, { headers });
  } catch {
    return err('DATABASE_UNAVAILABLE', 503);
  }
}
