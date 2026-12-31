import { NextRequest, NextResponse } from 'next/server';
import { isGameUuid } from '@slopboy/catalog';
import { currentSubject } from '../../../../../lib/auth/server';
import { sameOriginMutation } from '../../../../../lib/auth/auth-contract';
import { readBoundedJson } from '../../../../../server/bounded-json';
import { parsePlayEventInput } from '../../../../../server/community-contracts';
import { revalidatePublicCatalog } from '../../../../../server/catalog-cache';
import { recordGamePlayEvent } from '../../../../../server/game-sharing-queries';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const headers = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
};
const err = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

/** Records a bounded play session count/duration ping for visible games (#37). */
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
  const { gameId } = await params;
  if (!isGameUuid(gameId)) return err('NOT_FOUND', 404);

  let body: unknown;
  try {
    body = await readBoundedJson(request, 512);
  } catch {
    return err('INVALID_INPUT', 400);
  }
  const parsed = parsePlayEventInput(body);
  if (!parsed) return err('INVALID_INPUT', 400);

  try {
    const subject = await currentSubject();
    const updated = await recordGamePlayEvent(
      gameId,
      subject?.emailVerified ? subject.id : null,
      parsed.durationMs,
    );
    if (!updated) return err('NOT_FOUND', 404);
    revalidatePublicCatalog();
    return NextResponse.json({ stats: updated }, { headers });
  } catch {
    return err('DATABASE_UNAVAILABLE', 503);
  }
}
