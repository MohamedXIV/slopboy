import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {
  filterAdminReports,
  filterReviewQueueGames,
  formatAdminTimestamp,
  REPORT_RESOLUTION_PRESETS,
  reportCategoryTone,
  REVIEW_REASON_PRESETS,
  summarizeAdminQueue,
  type AdminReportSummary,
  type AdminReviewGameSummary,
} from '../apps/web/lib/admin-moderation-ui.ts';
import {parseModerationDecisionInput} from '../apps/web/server/community-contracts.ts';

const SAMPLE_REVIEWS: AdminReviewGameSummary[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    title: 'Star Hopper',
    tagline: 'Arcade jumper',
    genre: 'arcade',
    status: 'review_pending',
    visibility: 'private',
    updatedAt: '2026-12-28T11:30:00.000Z',
    currentPublishedRevisionId: null,
    ownerName: 'Alice',
    revisions: [
      {
        id: '22222222-2222-4222-8222-222222222222',
        number: 1,
        status: 'draft',
        engineId: 'kaplay',
        engineVersion: '3001.0',
        createdAt: '2026-12-28T11:20:00.000Z',
      },
    ],
    openReports: 0,
    lastReview: null,
  },
  {
    id: '33333333-3333-4333-8333-333333333333',
    title: 'Pixel Drift',
    tagline: 'Retro racer',
    genre: 'racing',
    status: 'published',
    visibility: 'public',
    updatedAt: '2026-12-28T08:00:00.000Z',
    currentPublishedRevisionId: '44444444-4444-4444-8444-444444444444',
    ownerName: 'Bob',
    revisions: [],
    openReports: 1,
    lastReview: {
      decision: 'approved',
      reason: 'Verified',
      reviewedAt: '2026-12-28T08:00:00.000Z',
    },
  },
];

const SAMPLE_REPORTS: AdminReportSummary[] = [
  {
    id: '55555555-5555-4555-8555-555555555555',
    gameId: '33333333-3333-4333-8333-333333333333',
    gameTitle: 'Pixel Drift',
    gameStatus: 'published',
    gameVisibility: 'public',
    reporterName: 'Charlie',
    category: 'safety',
    details: 'Suspicious external redirect attempt',
    status: 'open',
    resolutionNote: null,
    reviewerName: null,
    createdAt: '2026-12-28T11:50:00.000Z',
    resolvedAt: null,
  },
  {
    id: '66666666-6666-4666-8666-666666666666',
    gameId: '33333333-3333-4333-8333-333333333333',
    gameTitle: 'Pixel Drift',
    gameStatus: 'published',
    gameVisibility: 'public',
    reporterName: 'Dana',
    category: 'broken',
    details: 'Audio cuts out on level 2',
    status: 'resolved',
    resolutionNote: 'Fixed in revision 2',
    reviewerName: 'Operator',
    createdAt: '2026-12-27T10:00:00.000Z',
    resolvedAt: '2026-12-27T12:00:00.000Z',
  },
];

test('#38 admin overview summary accurately counts pending reviews, published games, open reports, and platform catalog', () => {
  assert.deepEqual(summarizeAdminQueue(SAMPLE_REVIEWS, SAMPLE_REPORTS, 3), {
    pendingReviews: 1,
    publishedGames: 1,
    openReports: 1,
    platformGames: 3,
  });
});

test('#38 review queue and reports filters match titles, creators, genres, categories, and details', () => {
  assert.equal(filterReviewQueueGames(SAMPLE_REVIEWS, 'alice').length, 1);
  assert.equal(filterReviewQueueGames(SAMPLE_REVIEWS, 'racing').length, 1);
  assert.equal(filterReviewQueueGames(SAMPLE_REVIEWS, 'nonexistent').length, 0);

  assert.equal(filterAdminReports(SAMPLE_REPORTS, 'redirect').length, 1);
  assert.equal(filterAdminReports(SAMPLE_REPORTS, 'dana').length, 1);
  assert.equal(filterAdminReports(SAMPLE_REPORTS, '').length, 2);
});

test('#38 quick moderation and report presets satisfy audited reason requirements', () => {
  for (const preset of REVIEW_REASON_PRESETS) {
    assert.ok(preset.text.length >= 5, `Preset "${preset.label}" is too short`);
    assert.ok(parseModerationDecisionInput({decision: 'reject', reason: preset.text}));
    assert.ok(parseModerationDecisionInput({decision: 'unpublish', reason: preset.text}));
  }
  for (const preset of REPORT_RESOLUTION_PRESETS) {
    assert.ok(preset.text.length >= 5, `Report preset "${preset.label}" is too short`);
  }
  assert.equal(reportCategoryTone('safety'), 'danger');
  assert.equal(reportCategoryTone('copyright'), 'warning');
  assert.equal(reportCategoryTone('broken'), 'accent');
  assert.equal(reportCategoryTone('spam'), 'default');

  const base = Date.parse('2026-12-28T12:00:00.000Z');
  assert.equal(formatAdminTimestamp('2026-12-28T11:50:00.000Z', base), '10m ago');
});

test('#38 every /api/admin route enforces server-side currentSubject and canManagePlatformGames guards', () => {
  const adminRoutes = [
    'apps/web/app/api/admin/overview/route.ts',
    'apps/web/app/api/admin/reviews/route.ts',
    'apps/web/app/api/admin/reviews/[gameId]/route.ts',
    'apps/web/app/api/admin/reports/route.ts',
    'apps/web/app/api/admin/reports/[reportId]/route.ts',
  ];

  for (const routePath of adminRoutes) {
    const src = readFileSync(resolve(process.cwd(), routePath), 'utf8');
    assert.match(src, /currentSubject\(/, `${routePath} must verify session subject`);
    assert.match(src, /emailVerified/, `${routePath} must require verified email`);
    assert.match(src, /canManagePlatformGames\(/, `${routePath} must reject non-admins server-side`);
    assert.match(src, /'Cache-Control':\s*'private, no-store'/, `${routePath} must disable caching`);
  }

  for (const mutationRoute of [
    'apps/web/app/api/admin/reviews/[gameId]/route.ts',
    'apps/web/app/api/admin/reports/[reportId]/route.ts',
  ]) {
    const src = readFileSync(resolve(process.cwd(), mutationRoute), 'utf8');
    assert.match(src, /sameOriginMutation\(/, `${mutationRoute} must enforce same-origin mutation guard`);
  }
});
