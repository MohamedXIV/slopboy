import { NextRequest, NextResponse } from 'next/server';
import { isGameUuid } from '@slopboy/catalog';
import { currentSubject } from '../../../../../../lib/auth/server';
import { sameOriginMutation } from '../../../../../../lib/auth/auth-contract';
import { readBoundedJson } from '../../../../../../server/bounded-json';
import { parseReviewSubmissionInput } from '../../../../../../server/community-contracts';
import { transitionCreatorReview } from '../../../../../../server/moderation-queries';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const headers = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
};
const err = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

/** Creator submits a private draft for admin review or withdraws a pending submission (#38). */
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
    body = await readBoundedJson(request, 1024);
  } catch {
    return err('INVALID_INPUT', 400);
  }
  const parsed = parseReviewSubmissionInput(body);
  if (!parsed) return err('INVALID_INPUT', 400);

  try {
    const updated = await transitionCreatorReview(subject.id, gameId, parsed.action);
    if (!updated) return err('REVIEW_TRANSITION_UNAVAILABLE', 409);
    return NextResponse.json({ game: updated }, { headers });
  } catch {
    return err('DATABASE_UNAVAILABLE', 503);
  }
}
