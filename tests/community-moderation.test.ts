import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canCreatorSubmitForReview,
  canCreatorWithdrawReview,
  formatPlaytime,
  maskEmail,
  MAX_PLAY_EVENT_DURATION_MS,
  MAX_SHARE_EXPIRY_DAYS,
  parseModerationDecisionInput,
  parsePlayEventInput,
  parseRatingInput,
  parseReportResolutionInput,
  parseReportSubmissionInput,
  parseReviewSubmissionInput,
  parseRevokeShareInput,
  parseShareGrantInput,
} from '../apps/web/server/community-contracts.ts';
import {
  GRANT_GAME_ACCESS_SQL,
  LIST_GAME_SHARES_SQL,
  LIST_SHARED_WITH_ME_SQL,
  READ_GAME_RATINGS_SQL,
  READ_OWNER_GAME_STATS_SQL,
  READ_SHARED_VISIBLE_GAME_SQL,
  REVOKE_GAME_ACCESS_SQL,
  UPSERT_GAME_RATING_SQL,
} from '../apps/web/server/game-sharing-queries.ts';
import {
  ADMIN_APPROVE_GAME_SQL,
  ADMIN_NON_APPROVE_GAME_SQL,
  CREATE_GAME_REPORT_SQL,
  CREATOR_REVIEW_TRANSITION_SQL,
  LIST_ADMIN_REPORTS_SQL,
  LIST_ADMIN_REVIEW_QUEUE_SQL,
  RESOLVE_ADMIN_REPORT_SQL,
} from '../apps/web/server/moderation-queries.ts';

const VALID_UUID = '5b0edbf4-644d-43f4-9ad3-5506eacd05d3';

test('#35 share grant contract validates email, grantType, bounded expiry and rejects unknown fields', () => {
  assert.deepEqual(
    parseShareGrantInput({ email: '  Friend@Example.COM ', grantType: 'tester', expiresInDays: 14 }),
    { email: 'friend@example.com', grantType: 'tester', expiresInDays: 14 },
  );
  assert.deepEqual(parseShareGrantInput({ email: 'a@b.co' }), {
    email: 'a@b.co',
    grantType: 'friend',
    expiresInDays: null,
  });

  for (const bad of [
    null,
    {},
    { email: 'not-an-email' },
    { email: 'a@b.co', grantType: 'owner' },
    { email: 'a@b.co', grantType: 'admin' },
    { email: 'a@b.co', expiresInDays: 0 },
    { email: 'a@b.co', expiresInDays: MAX_SHARE_EXPIRY_DAYS + 1 },
    { email: 'a@b.co', expiresInDays: 3.5 },
    { email: 'a@b.co', actorId: VALID_UUID },
  ]) {
    assert.equal(parseShareGrantInput(bad), null, JSON.stringify(bad));
  }

  assert.deepEqual(parseRevokeShareInput({ userId: VALID_UUID }), { userId: VALID_UUID });
  assert.equal(parseRevokeShareInput({ userId: 'not-uuid' }), null);
  assert.equal(parseRevokeShareInput({ userId: VALID_UUID, extra: true }), null);

  assert.equal(maskEmail('alice@example.com'), 'al***@example.com');
  assert.equal(maskEmail('a@b.co'), '***@b.co');
  assert.equal(maskEmail(null), 'Account');
});

test('#37 ratings and play events enforce integer bounds and safe formatting', () => {
  for (const star of [1, 2, 3, 4, 5]) {
    assert.deepEqual(parseRatingInput({ rating: star }), { rating: star });
  }
  for (const bad of [null, {}, { rating: 0 }, { rating: 6 }, { rating: 3.5 }, { rating: '5' }, { rating: 5, userId: VALID_UUID }]) {
    assert.equal(parseRatingInput(bad), null);
  }

  assert.deepEqual(parsePlayEventInput({}), { durationMs: 0 });
  assert.deepEqual(parsePlayEventInput({ durationMs: 120_000 }), { durationMs: 120_000 });
  assert.equal(parsePlayEventInput({ durationMs: -1 }), null);
  assert.equal(parsePlayEventInput({ durationMs: MAX_PLAY_EVENT_DURATION_MS + 1 }), null);
  assert.equal(parsePlayEventInput({ durationMs: 12.5 }), null);

  assert.equal(formatPlaytime(0), '0m');
  assert.equal(formatPlaytime(15_000), '<1m');
  assert.equal(formatPlaytime(9 * 60_000), '9m');
  assert.equal(formatPlaytime(120 * 60_000), '2h');
  assert.equal(formatPlaytime(135 * 60_000), '2h 15m');
});

test('#38 moderation review contracts enforce pinned revision for approval and reason for rejection/unpublish', () => {
  assert.equal(canCreatorSubmitForReview('draft', 'private'), true);
  assert.equal(canCreatorSubmitForReview('published', 'public'), false);
  assert.equal(canCreatorWithdrawReview('review_pending', 'private'), true);
  assert.equal(canCreatorWithdrawReview('draft', 'private'), false);

  assert.deepEqual(parseReviewSubmissionInput({ action: 'submit' }), { action: 'submit' });
  assert.deepEqual(parseReviewSubmissionInput({ action: 'withdraw' }), { action: 'withdraw' });
  assert.equal(parseReviewSubmissionInput({ action: 'publish' }), null);

  // Approve requires a real revision UUID
  assert.equal(parseModerationDecisionInput({ decision: 'approve' }), null);
  assert.deepEqual(
    parseModerationDecisionInput({ decision: 'approve', revisionId: VALID_UUID, reason: '  Verified  ' }),
    { decision: 'approve', revisionId: VALID_UUID, reason: 'Verified' },
  );

  // Reject and unpublish require a non-trivial reason (>= 5 chars)
  assert.equal(parseModerationDecisionInput({ decision: 'reject', reason: 'no' }), null);
  assert.equal(parseModerationDecisionInput({ decision: 'unpublish' }), null);
  assert.deepEqual(
    parseModerationDecisionInput({ decision: 'reject', reason: 'Missing controls guide' }),
    { decision: 'reject', revisionId: null, reason: 'Missing controls guide' },
  );
  assert.deepEqual(
    parseModerationDecisionInput({ decision: 'unpublish', reason: 'Confirmed policy violation' }),
    { decision: 'unpublish', revisionId: null, reason: 'Confirmed policy violation' },
  );
});

test('#39 player report submission and admin resolution contracts fail closed', () => {
  assert.deepEqual(
    parseReportSubmissionInput({ category: 'safety', details: '  Game attempts suspicious redirect  ' }),
    { category: 'safety', details: 'Game attempts suspicious redirect' },
  );
  for (const bad of [
    null,
    { category: 'unknown', details: 'Long enough report details' },
    { category: 'spam', details: 'too short' },
    { category: 'spam', details: 'x'.repeat(1001) },
    { category: 'broken', details: 'Long enough details', reporterId: VALID_UUID },
  ]) {
    assert.equal(parseReportSubmissionInput(bad), null);
  }

  assert.deepEqual(
    parseReportResolutionInput({ status: 'reviewing' }),
    { status: 'reviewing', resolutionNote: null, unpublishGame: false },
  );
  // Unpublishing via report requires status='resolved' AND a note >= 5 chars
  assert.equal(
    parseReportResolutionInput({ status: 'dismissed', resolutionNote: 'Invalid', unpublishGame: true }),
    null,
  );
  assert.equal(
    parseReportResolutionInput({ status: 'resolved', resolutionNote: 'ok', unpublishGame: true }),
    null,
  );
  assert.deepEqual(
    parseReportResolutionInput({
      status: 'resolved',
      resolutionNote: 'Confirmed copyright violation',
      unpublishGame: true,
    }),
    { status: 'resolved', resolutionNote: 'Confirmed copyright violation', unpublishGame: true },
  );
});

test('SQL queries enforce server-side ownership, admin roles, expiry checks, audit logging and zero source leaks', () => {
  // Sharing queries enforce expiry and never leak source/storage keys
  for (const sql of [
    READ_SHARED_VISIBLE_GAME_SQL,
    LIST_SHARED_WITH_ME_SQL,
    LIST_GAME_SHARES_SQL,
    READ_GAME_RATINGS_SQL,
    READ_OWNER_GAME_STATS_SQL,
  ]) {
    assert.doesNotMatch(sql, /storage_key|source_text|entrypoint/i);
  }
  assert.match(READ_SHARED_VISIBLE_GAME_SQL, /ga\.expires_at IS NULL OR ga\.expires_at > clock_timestamp\(\)/);
  assert.match(LIST_SHARED_WITH_ME_SQL, /ga\.expires_at IS NULL OR ga\.expires_at > clock_timestamp\(\)/);
  assert.match(GRANT_GAME_ACCESS_SQL, /INSERT INTO public\.audit_events/);
  assert.match(REVOKE_GAME_ACCESS_SQL, /INSERT INTO public\.audit_events/);
  assert.match(UPSERT_GAME_RATING_SQL, /g\.owner_id <> u\.id/);

  // Admin moderation queries strictly verify role = 'admin' in SQL and record audit events
  for (const sql of [
    LIST_ADMIN_REVIEW_QUEUE_SQL,
    ADMIN_APPROVE_GAME_SQL,
    ADMIN_NON_APPROVE_GAME_SQL,
    LIST_ADMIN_REPORTS_SQL,
    RESOLVE_ADMIN_REPORT_SQL,
  ]) {
    assert.match(sql, /role = 'admin'/);
    assert.doesNotMatch(sql, /storage_key|source_text/i);
  }
  for (const mutSql of [
    CREATOR_REVIEW_TRANSITION_SQL,
    ADMIN_APPROVE_GAME_SQL,
    ADMIN_NON_APPROVE_GAME_SQL,
    CREATE_GAME_REPORT_SQL,
    RESOLVE_ADMIN_REPORT_SQL,
  ]) {
    assert.match(mutSql, /INSERT INTO public\.audit_events/);
  }
  // Creator review transition can NEVER set visibility='public' or status='published'
  assert.doesNotMatch(CREATOR_REVIEW_TRANSITION_SQL, /'published'|'public'/);
  // Admin approve requires an existing revision belonging to the exact game
  assert.match(ADMIN_APPROVE_GAME_SQL, /r\.id = \$4::uuid AND r\.game_id = \$3::uuid/);
});
