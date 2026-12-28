import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {
  filterShareGrants,
  formatAverageSession,
  shareExpiryStatus,
  shareRoleDescription,
  type ShareGrantEntry,
} from '../apps/web/lib/game-sharing-ui.ts';
import {
  GRANT_GAME_ACCESS_SQL,
  LIST_GAME_SHARES_SQL,
  LIST_SHARED_WITH_ME_SQL,
  READ_SHARED_VISIBLE_GAME_SQL,
  REVOKE_GAME_ACCESS_SQL,
} from '../apps/web/server/game-sharing-queries.ts';

const SAMPLE_SHARES: ShareGrantEntry[] = [
  {
    userId: '11111111-1111-4111-8111-111111111111',
    displayName: 'Nadia',
    maskedEmail: 'na***@example.com',
    grantType: 'tester',
    createdAt: '2026-12-20T10:00:00.000Z',
    expiresAt: '2026-12-30T10:00:00.000Z',
  },
  {
    userId: '22222222-2222-4222-8222-222222222222',
    displayName: 'Omar',
    maskedEmail: 'om***@example.com',
    grantType: 'friend',
    createdAt: '2026-12-10T10:00:00.000Z',
    expiresAt: null,
  },
];

test('#35 share expiry status accurately distinguishes active, expiring soon, expired, and no-expiry grants', () => {
  const now = Date.parse('2026-12-28T10:00:00.000Z');
  assert.deepEqual(shareExpiryStatus(null, now), {
    label: 'No expiry',
    tone: 'default',
    expired: false,
    daysLeft: null,
  });

  const soon = shareExpiryStatus('2026-12-30T10:00:00.000Z', now);
  assert.equal(soon.tone, 'warning');
  assert.equal(soon.expired, false);
  assert.equal(soon.daysLeft, 2);

  const active = shareExpiryStatus('2027-01-20T10:00:00.000Z', now);
  assert.equal(active.tone, 'success');
  assert.equal(active.expired, false);

  const expired = shareExpiryStatus('2026-12-27T10:00:00.000Z', now);
  assert.equal(expired.tone, 'danger');
  assert.equal(expired.expired, true);
});

test('#35 share grant search, role descriptions, and average session formatting work cleanly', () => {
  assert.equal(filterShareGrants(SAMPLE_SHARES, 'nadia').length, 1);
  assert.equal(filterShareGrants(SAMPLE_SHARES, 'friend').length, 1);
  assert.equal(filterShareGrants(SAMPLE_SHARES, '').length, 2);
  assert.match(shareRoleDescription('tester'), /tester/i);
  assert.equal(formatAverageSession(0, 0), '—');
  assert.equal(formatAverageSession(2, 600_000), '5m avg');
});

test('#35 private friend access routes and SQL enforce explicit grants, expiry, revocation, and zero source leaks', () => {
  for (const routePath of [
    'apps/web/app/api/manage/games/[gameId]/shares/route.ts',
    'apps/web/app/api/account/shared-games/route.ts',
  ]) {
    const src = readFileSync(resolve(process.cwd(), routePath), 'utf8');
    assert.match(src, /currentSubject\(/, `${routePath} must verify session`);
    assert.match(src, /emailVerified/, `${routePath} must require verified email`);
    assert.match(src, /'Cache-Control':\s*'private, no-store'/, `${routePath} must disable caching`);
  }

  const sharesRoute = readFileSync(
    resolve(process.cwd(), 'apps/web/app/api/manage/games/[gameId]/shares/route.ts'),
    'utf8',
  );
  assert.match(sharesRoute, /sameOriginMutation\(/);
  assert.match(sharesRoute, /parseShareGrantInput\(/);
  assert.match(sharesRoute, /parseRevokeShareInput\(/);

  for (const sql of [
    GRANT_GAME_ACCESS_SQL,
    REVOKE_GAME_ACCESS_SQL,
    LIST_GAME_SHARES_SQL,
    LIST_SHARED_WITH_ME_SQL,
    READ_SHARED_VISIBLE_GAME_SQL,
  ]) {
    assert.doesNotMatch(sql, /storage_key|source_text/i);
  }
  assert.match(LIST_SHARED_WITH_ME_SQL, /ga\.expires_at IS NULL OR ga\.expires_at > clock_timestamp\(\)/);
  assert.match(READ_SHARED_VISIBLE_GAME_SQL, /ga\.expires_at IS NULL OR ga\.expires_at > clock_timestamp\(\)/);
});
