import { NextRequest, NextResponse } from 'next/server';
import { isGameUuid } from '@slopboy/catalog';
import { currentSubject } from '../../../../../lib/auth/server';
import { sameOriginMutation } from '../../../../../lib/auth/auth-contract';
import { readBoundedJson } from '../../../../../server/bounded-json';
import { parseRatingInput } from '../../../../../server/community-contracts';
import { revalidatePublicCatalog } from '../../../../../server/catalog-cache';
import {
  deleteGameRating,
  readGameRatings,
  upsertGameRating,
} from '../../../../../server/game-sharing-queries';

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
  const { gameId } = await params;
  if (!isGameUuid(gameId)) return err('NOT_FOUND', 404);
  try {
    const subject = await currentSubject();
    const summary = await readGameRatings(gameId, subject?.emailVerified ? subject.id : null);
    if (!summary) return err('NOT_FOUND', 404);
    return NextResponse.json({ summary }, { headers });
  } catch {
    return err('DATABASE_UNAVAILABLE', 503);
  }
}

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
  const { gameId } = await params;
  if (!isGameUuid(gameId)) return err('NOT_FOUND', 404);

  let body: unknown;
  try {
    body = await readBoundedJson(request, 512);
  } catch {
    return err('INVALID_INPUT', 400);
  }
  const parsed = parseRatingInput(body);
  if (!parsed) return err('INVALID_INPUT', 400);

  try {
    const saved = await upsertGameRating(gameId, subject.id, parsed.rating);
    if (!saved) return err('RATING_NOT_ALLOWED', 403);
    revalidatePublicCatalog();
    const summary = await readGameRatings(gameId, subject.id);
    return NextResponse.json({ summary }, { headers });
  } catch {
    return err('DATABASE_UNAVAILABLE', 503);
  }
}

export async function DELETE(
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
  const { gameId } = await params;
  if (!isGameUuid(gameId)) return err('NOT_FOUND', 404);

  try {
    await deleteGameRating(gameId, subject.id);
    revalidatePublicCatalog();
    const summary = await readGameRatings(gameId, subject.id);
    return NextResponse.json({ summary }, { headers });
  } catch {
    return err('DATABASE_UNAVAILABLE', 503);
  }
}
