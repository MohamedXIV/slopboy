/**
 * Pure presentation and status derivation helpers for My Games (/dashboard)
 * and Connected Apps (/dashboard/connected-apps) (#34).
 *
 * Security & honesty invariants:
 * - Never fabricate connected/synced badges when delegation is disabled or unavailable.
 * - Unvalidated source drafts NEVER unlock preview; they surface explicit attention state.
 */

export interface DashboardRevision {
  readonly id: string;
  readonly revisionNumber: number;
  readonly releaseVersion: string | null;
  readonly status: string;
  readonly engineId: string;
  readonly engineVersion: string;
  readonly deviceProfile?: string | null;
}

export interface DashboardSourceDraft {
  readonly savedAt: string;
  readonly validated: boolean;
}

export interface DashboardGame {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly visibility: string;
  readonly latestRevision: DashboardRevision | null;
  readonly sourceDraft: DashboardSourceDraft | null;
}

export type DashboardFilter =
  | 'all'
  | 'draft'
  | 'review_pending'
  | 'published'
  | 'attention';

export type StatusTone = 'default' | 'accent' | 'success' | 'warning' | 'danger';

export interface GameBuildOutcome {
  readonly label: string;
  readonly tone: StatusTone;
  readonly detail: string;
  readonly needsAttention: boolean;
  readonly canPreviewDraft: boolean;
  readonly previewDisabledReason: string | null;
}

export interface IntegrationSnapshot {
  readonly state: 'loading' | 'ready' | 'disabled' | 'unavailable';
  readonly pendingCount: number;
  readonly activeCount: number;
}

export interface DashboardSummaryMetrics {
  readonly totalGames: number;
  readonly readyOrLiveCount: number;
  readonly inReviewCount: number;
  readonly attentionCount: number;
  readonly pendingAppRequests: number;
  readonly activeAppGrants: number;
}

const FAILED_REVISION_STATUSES = new Set(['failed', 'rejected', 'error']);
const BUILDING_REVISION_STATUSES = new Set(['queued', 'building']);

export function deriveGameBuildOutcome(game: DashboardGame): GameBuildOutcome {
  const revStatus = game.latestRevision?.status.toLowerCase() ?? null;

  if (game.sourceDraft && !game.sourceDraft.validated) {
    return {
      label: 'Validation failed',
      tone: 'danger',
      detail: 'Source draft did not pass validation checks. Open Manage to inspect diagnostics and fix the code.',
      needsAttention: true,
      canPreviewDraft: false,
      previewDisabledReason: 'Preview is locked until source validation passes.',
    };
  }

  if (revStatus && FAILED_REVISION_STATUSES.has(revStatus)) {
    const isRejected = revStatus === 'rejected';
    return {
      label: isRejected ? 'Revision rejected' : 'Build failed',
      tone: 'danger',
      detail: isRejected
        ? 'The latest revision was rejected during review. Update your draft and resubmit when ready.'
        : 'The latest isolated build failed. Review diagnostics in Manage before retrying.',
      needsAttention: true,
      canPreviewDraft: Boolean(game.sourceDraft?.validated),
      previewDisabledReason: game.sourceDraft?.validated
        ? null
        : 'Fix the failed revision before opening preview.',
    };
  }

  if (revStatus && BUILDING_REVISION_STATUSES.has(revStatus)) {
    return {
      label: revStatus === 'queued' ? 'Build queued' : 'Building cartridge',
      tone: 'warning',
      detail: 'Isolated build is still in progress. Refresh to check the latest result.',
      needsAttention: false,
      canPreviewDraft: false,
      previewDisabledReason: 'Wait for the isolated build to finish.',
    };
  }

  if (game.status === 'review_pending') {
    return {
      label: 'In moderation review',
      tone: 'warning',
      detail: 'Submitted for human moderation review. Remains private until explicitly approved.',
      needsAttention: false,
      canPreviewDraft: Boolean(game.sourceDraft?.validated),
      previewDisabledReason: game.sourceDraft?.validated
        ? null
        : 'Preview is available for validated source drafts.',
    };
  }

  if (game.visibility === 'public' && game.status === 'published') {
    return {
      label: 'Published live',
      tone: 'success',
      detail: 'Approved immutable revision is live in public discovery.',
      needsAttention: false,
      canPreviewDraft: false,
      previewDisabledReason: null,
    };
  }

  if (game.sourceDraft?.validated) {
    return {
      label: 'Source validated',
      tone: 'success',
      detail: 'Private draft passed source validation and can run in the isolated sandbox preview.',
      needsAttention: false,
      canPreviewDraft: true,
      previewDisabledReason: null,
    };
  }

  if (game.latestRevision) {
    return {
      label: `Revision ${game.latestRevision.revisionNumber} · ${game.latestRevision.status}`,
      tone: 'accent',
      detail: `${game.latestRevision.engineId} ${game.latestRevision.engineVersion}`,
      needsAttention: false,
      canPreviewDraft: false,
      previewDisabledReason: 'Save a validated source draft to open private preview.',
    };
  }

  return {
    label: 'Empty draft',
    tone: 'default',
    detail: 'No source code or cartridge revisions saved yet. Open Manage to paste code or connect an AI assistant.',
    needsAttention: false,
    canPreviewDraft: false,
    previewDisabledReason: 'Save validated game code first to unlock preview.',
  };
}

export function summarizeDashboardMetrics(
  games: readonly DashboardGame[],
  integration: IntegrationSnapshot,
): DashboardSummaryMetrics {
  let readyOrLiveCount = 0;
  let inReviewCount = 0;
  let attentionCount = 0;

  for (const game of games) {
    const outcome = deriveGameBuildOutcome(game);
    if (outcome.needsAttention) {
      attentionCount += 1;
    } else if (game.status === 'review_pending') {
      inReviewCount += 1;
    } else if (
      (game.visibility === 'public' && game.status === 'published') ||
      game.sourceDraft?.validated
    ) {
      readyOrLiveCount += 1;
    }
  }

  return {
    totalGames: games.length,
    readyOrLiveCount,
    inReviewCount,
    attentionCount,
    pendingAppRequests: integration.state === 'ready' ? integration.pendingCount : 0,
    activeAppGrants: integration.state === 'ready' ? integration.activeCount : 0,
  };
}

export function filterDashboardGames(
  games: readonly DashboardGame[],
  filter: DashboardFilter,
  query: string,
): readonly DashboardGame[] {
  const normalized = query.trim().toLowerCase();
  return games.filter((game) => {
    const outcome = deriveGameBuildOutcome(game);
    if (filter === 'draft' && game.status !== 'draft') return false;
    if (filter === 'review_pending' && game.status !== 'review_pending') return false;
    if (filter === 'published' && game.status !== 'published') return false;
    if (filter === 'attention' && !outcome.needsAttention) return false;

    if (!normalized) return true;
    const haystack = [
      game.title,
      game.status,
      game.visibility,
      outcome.label,
      game.latestRevision?.engineId ?? '',
      game.latestRevision?.engineVersion ?? '',
      game.latestRevision?.deviceProfile ?? '',
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(normalized);
  });
}

export function formatIntegrationClientLabel(clientId: string, issuer: string): string {
  const combined = `${clientId} ${issuer}`.toLowerCase();
  if (combined.includes('openai') || combined.includes('chatgpt')) return 'ChatGPT';
  if (combined.includes('anthropic') || combined.includes('claude')) return 'Claude';
  if (combined.includes('google') || combined.includes('gemini')) return 'Gemini';
  return 'External AI client';
}

export function formatRelativeOrDate(iso: string, nowMs = Date.now()): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso;
  const diffSec = Math.round((nowMs - parsed) / 1000);
  if (diffSec >= 0 && diffSec < 60) return 'Just now';
  if (diffSec >= 60 && diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec >= 3600 && diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec >= 86400 && diffSec < 7 * 86400) return `${Math.floor(diffSec / 86400)}d ago`;
  return new Date(parsed).toLocaleDateString();
}
