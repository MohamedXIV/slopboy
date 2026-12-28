import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {
  ABUSE_RATE_LIMITS,
  parseModerationAppealInput,
  redactPrivateLogFields,
  sanitizeModerationAuditNote,
  SlidingWindowRateLimiter,
} from '../apps/web/server/rate-limit-policy.ts';

const VALID_UUID = '5b0edbf4-644d-43f4-9ad3-5506eacd05d3';

test('#39 sliding window rate limiter enforces request caps, returns retryAfterSeconds, and resets after window', () => {
  const limiter = new SlidingWindowRateLimiter({maxRequests: 2, windowMs: 60_000, maxBuckets: 10});
  const t0 = 1_700_000_000_000;

  assert.deepEqual(limiter.check('user-1', t0), {allowed: true, remaining: 1, retryAfterSeconds: 0});
  assert.deepEqual(limiter.check('user-1', t0 + 5_000), {allowed: true, remaining: 0, retryAfterSeconds: 0});

  const blocked = limiter.check('user-1', t0 + 10_000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.equal(blocked.retryAfterSeconds, 50);

  // Separate actor is unaffected
  assert.equal(limiter.check('user-2', t0 + 10_000).allowed, true);

  // After window elapses, user-1 can proceed again
  assert.equal(limiter.check('user-1', t0 + 61_000).allowed, true);
});

test('#39 moderation audit sanitization redacts emails, tokens, signed URLs, and forbidden private fields', () => {
  const rawNote =
    'Reported by user@example.com with Bearer secret_abc123 and https://slopboy.app/file?sig=deadbeef99';
  const cleaned = sanitizeModerationAuditNote(rawNote);
  assert.ok(!cleaned.includes('user@example.com'));
  assert.ok(!cleaned.includes('secret_abc123'));
  assert.ok(!cleaned.includes('deadbeef99'));
  assert.match(cleaned, /\[REDACTED_EMAIL\]/);
  assert.match(cleaned, /\[REDACTED_TOKEN\]/);
  assert.match(cleaned, /sig=\[REDACTED\]/);

  const redacted = redactPrivateLogFields({
    decision: 'unpublished',
    reason: 'Contact creator@example.com about safety issue',
    storage_key: 'private/secret.slop',
    source_text: 'console.log("secret")',
    authorization: 'Bearer xyz',
    reportCount: 3,
  });
  assert.equal(redacted.decision, 'unpublished');
  assert.equal(redacted.reportCount, 3);
  assert.equal(redacted.storage_key, undefined);
  assert.equal(redacted.source_text, undefined);
  assert.equal(redacted.authorization, undefined);
  assert.ok(!String(redacted.reason).includes('creator@example.com'));
});

test('#39 moderation appeal parser validates bounded reasons and rejects malformed or extra fields', () => {
  const appeal = parseModerationAppealInput({
    reason: 'We fixed the sandbox warning and removed the broken level transition.',
    revisionId: VALID_UUID,
  });
  assert.deepEqual(appeal, {
    reason: 'We fixed the sandbox warning and removed the broken level transition.',
    revisionId: VALID_UUID,
  });

  for (const bad of [
    null,
    {},
    {reason: 'too short'},
    {reason: 'x'.repeat(1001)},
    {reason: 'Valid length appeal reason', revisionId: 'not-a-uuid'},
    {reason: 'Valid length appeal reason', actorId: VALID_UUID},
  ]) {
    assert.equal(parseModerationAppealInput(bad), null, JSON.stringify(bad));
  }
});

test('#39 report routes and policy enforce quotas, bounded payloads, origin guards, and admin access control', () => {
  assert.equal(ABUSE_RATE_LIMITS.reports.maxRequests, 10);
  assert.equal(ABUSE_RATE_LIMITS.reports.maxPayloadBytes, 4096);
  assert.equal(ABUSE_RATE_LIMITS.ratings.maxPayloadBytes, 512);

  const reportRoute = readFileSync(
    resolve(process.cwd(), 'apps/web/app/api/games/[gameId]/reports/route.ts'),
    'utf8',
  );
  assert.match(reportRoute, /sameOriginMutation\(/);
  assert.match(reportRoute, /readBoundedJson\(request,\s*4096\)/);
  assert.match(reportRoute, /REPORT_QUOTA_EXCEEDED', 429/);
  assert.match(reportRoute, /ALREADY_REPORTED', 409/);

  const adminReportRoute = readFileSync(
    resolve(process.cwd(), 'apps/web/app/api/admin/reports/[reportId]/route.ts'),
    'utf8',
  );
  assert.match(adminReportRoute, /sameOriginMutation\(/);
  assert.match(adminReportRoute, /canManagePlatformGames\(/);
  assert.match(adminReportRoute, /'Cache-Control':\s*'private, no-store'/);
});
