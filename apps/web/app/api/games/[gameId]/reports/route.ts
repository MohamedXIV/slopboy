import { NextRequest, NextResponse } from 'next/server';
import { isGameUuid } from '@slopboy/catalog';
import { currentSubject } from '../../../../../lib/auth/server';
import { sameOriginMutation } from '../../../../../lib/auth/auth-contract';
import { readBoundedJson } from '../../../../../server/bounded-json';
import { parseReportSubmissionInput } from '../../../../../server/community-contracts';
import { submitGameReport } from '../../../../../server/moderation-queries';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const headers = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
};
const err = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

/** Signed-in player submits an abuse/safety/broken game report (#39). */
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
    body = await readBoundedJson(request, 4096);
  } catch {
    return err('INVALID_INPUT', 400);
  }
  const parsed = parseReportSubmissionInput(body);
  if (!parsed) return err('INVALID_INPUT', 400);

  try {
    const outcome = await submitGameReport(subject.id, gameId, parsed);
    if (!outcome.ok) {
      if (outcome.reason === 'NOT_FOUND') return err('NOT_FOUND', 404);
      if (outcome.reason === 'QUOTA_EXCEEDED') return err('REPORT_QUOTA_EXCEEDED', 429);
      return err('ALREADY_REPORTED', 409);
    }
    return NextResponse.json(
      {
        report: {
          id: outcome.reportId,
          status: outcome.status,
          createdAt: outcome.createdAt,
        },
      },
      { status: 201, headers },
    );
  } catch {
    return err('DATABASE_UNAVAILABLE', 503);
  }
}
