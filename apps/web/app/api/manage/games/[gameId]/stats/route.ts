import { NextRequest, NextResponse } from 'next/server';
import { isGameUuid } from '@slopboy/catalog';
import { currentSubject } from '../../../../../../lib/auth/server';
import { readOwnerGameStats } from '../../../../../../server/game-sharing-queries';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const headers = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
};
const err = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ gameId: string }> },
) {
  const subject = await currentSubject();
  if (!subject) return err('UNAUTHENTICATED', 401);
  if (!subject.emailVerified) return err('FORBIDDEN', 403);
  const { gameId } = await params;
  if (!isGameUuid(gameId)) return err('NOT_FOUND', 404);

  try {
    const stats = await readOwnerGameStats(subject.id, gameId);
    if (!stats) return err('NOT_FOUND', 404);
    return NextResponse.json({ stats }, { headers });
  } catch {
    return err('DATABASE_UNAVAILABLE', 503);
  }
}
