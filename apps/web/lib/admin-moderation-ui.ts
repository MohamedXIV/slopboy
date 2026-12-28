/**
 * Pure UI helper & triage utilities for the operator-only /admin portal (#38).
 *
 * Keeps search, overview counts, quick audit-reason presets, and category tone
 * mapping deterministic and unit-testable without weakening server-side auth.
 */

export interface AdminReviewRevisionSummary {
  readonly id: string;
  readonly number: number;
  readonly status: string;
  readonly engineId: string;
  readonly engineVersion: string;
  readonly createdAt: string;
}

export interface AdminReviewGameSummary {
  readonly id: string;
  readonly title: string;
  readonly tagline: string | null;
  readonly genre: string;
  readonly status: string;
  readonly visibility: string;
  readonly updatedAt: string;
  readonly currentPublishedRevisionId: string | null;
  readonly ownerName: string;
  readonly revisions: readonly AdminReviewRevisionSummary[];
  readonly openReports: number;
  readonly lastReview: {
    readonly decision: string;
    readonly reason: string | null;
    readonly reviewedAt: string;
  } | null;
}

export interface AdminReportSummary {
  readonly id: string;
  readonly gameId: string;
  readonly gameTitle: string;
  readonly gameStatus: string;
  readonly gameVisibility: string;
  readonly reporterName: string;
  readonly category: string;
  readonly details: string;
  readonly status: string;
  readonly resolutionNote: string | null;
  readonly reviewerName: string | null;
  readonly createdAt: string;
  readonly resolvedAt: string | null;
}

export interface AdminOverviewCounts {
  readonly pendingReviews: number;
  readonly publishedGames: number;
  readonly openReports: number;
  readonly platformGames: number;
}

export type AdminChipTone = 'default' | 'accent' | 'success' | 'warning' | 'danger';

export const REVIEW_REASON_PRESETS: readonly {readonly label: string; readonly text: string}[] = [
  {label: 'Verified release', text: 'Verified playable build, controls, and sandbox compliance.'},
  {label: 'Broken build', text: 'Build failed smoke verification; please fix and resubmit.'},
  {label: 'Missing info', text: 'Controls or gameplay metadata incomplete; returned to draft.'},
  {label: 'Policy revoke', text: 'Public visibility revoked following policy or safety review.'},
];

export const REPORT_RESOLUTION_PRESETS: readonly {readonly label: string; readonly text: string}[] = [
  {label: 'No violation', text: 'Reviewed report; no policy or safety violation found.'},
  {label: 'Creator notified', text: 'Confirmed technical issue and notified creator to update draft.'},
  {label: 'Policy takedown', text: 'Confirmed policy violation; removed game from public discovery.'},
];

export function reportCategoryTone(category: string): AdminChipTone {
  switch (category.toLowerCase()) {
    case 'safety':
      return 'danger';
    case 'copyright':
      return 'warning';
    case 'broken':
      return 'accent';
    default:
      return 'default';
  }
}

export function summarizeAdminQueue(
  reviews: readonly Pick<AdminReviewGameSummary, 'status' | 'visibility'>[],
  reports: readonly Pick<AdminReportSummary, 'status'>[],
  platformGamesCount: number,
): AdminOverviewCounts {
  let pendingReviews = 0;
  let publishedGames = 0;
  for (const item of reviews) {
    if (item.status === 'review_pending') pendingReviews += 1;
    if (item.status === 'published' && item.visibility === 'public') publishedGames += 1;
  }

  let openReports = 0;
  for (const rep of reports) {
    if (rep.status === 'open' || rep.status === 'reviewing') openReports += 1;
  }

  return {
    pendingReviews,
    publishedGames,
    openReports,
    platformGames: Math.max(0, platformGamesCount),
  };
}

export function filterReviewQueueGames<T extends AdminReviewGameSummary>(
  games: readonly T[],
  query: string,
): readonly T[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return games;
  return games.filter((game) => {
    const haystack = [
      game.title,
      game.ownerName,
      game.genre,
      game.status,
      game.visibility,
      game.tagline ?? '',
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(normalized);
  });
}

export function filterAdminReports<T extends AdminReportSummary>(
  reports: readonly T[],
  query: string,
): readonly T[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return reports;
  return reports.filter((report) => {
    const haystack = [
      report.gameTitle,
      report.reporterName,
      report.category,
      report.details,
      report.status,
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(normalized);
  });
}

export function formatAdminTimestamp(iso: string, nowMs = Date.now()): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso;
  const diffSec = Math.round((nowMs - parsed) / 1000);
  if (diffSec >= 0 && diffSec < 60) return 'Just now';
  if (diffSec >= 60 && diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec >= 3600 && diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec >= 86400 && diffSec < 7 * 86400) return `${Math.floor(diffSec / 86400)}d ago`;
  return new Date(parsed).toLocaleDateString();
}
