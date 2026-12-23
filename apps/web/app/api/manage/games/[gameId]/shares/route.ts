import { NextRequest, NextResponse } from 'next/server';
import { isGameUuid } from '@slopboy/catalog';
import { currentSubject } from '../../../../../../lib/auth/server';
import { sameOriginMutation } from '../../../../../../lib/auth/auth-contract';
import { readBoundedJson } from '../../../../../../server/bounded-json';
import {
  parseRevokeShareInput,
  parseShareGrantInput,
} from '../../../../../../server/community-contracts';
import {
  grantGameAccess,
  listGameShares,
  revokeGameAccess,
} from '../../../../../../server/game-sharing-queries';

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
    const shares = await listGameShares(subject.id, gameId);
    if (shares === null) return err('NOT_FOUND', 404);
    return NextResponse.json({ shares }, { headers });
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
    body = await readBoundedJson(request, 2048);
  } catch {
    return err('INVALID_INPUT', 400);
  }
  const parsed = parseShareGrantInput(body);
  if (!parsed) return err('INVALID_INPUT', 400);

  try {
    const outcome = await grantGameAccess(subject.id, gameId, parsed);
    if (!outcome.ok) {
      if (outcome.reason === 'NOT_FOUND') return err('NOT_FOUND', 404);
      if (outcome.reason === 'QUOTA_EXCEEDED') return err('SHARE_LIMIT_REACHED', 429);
      return err('RECIPIENT_UNAVAILABLE', 404);
    }
    return NextResponse.json({ share: outcome.share }, { status: 201, headers });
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

  let body: unknown;
  try {
    body = await readBoundedJson(request, 1024);
  } catch {
    return err('INVALID_INPUT', 400);
  }
  const parsed = parseRevokeShareInput(body);
  if (!parsed) return err('INVALID_INPUT', 400);

  try {
    const outcome = await revokeGameAccess(subject.id, gameId, parsed.userId);
    if (outcome !== 'revoked') return err('NOT_FOUND', 404);
    return NextResponse.json({ revoked: true, userId: parsed.userId }, { headers });
  } catch {
    return err('DATABASE_UNAVAILABLE', 503);
  }
}
