/**
 * Pure validation & policy contracts for:
 * - #35 Private friend sharing grants
 * - #37 Creator analytics, play events & player ratings
 * - #38 Admin publication moderation queue
 * - #39 User game reports
 *
 * Kept free of database/framework imports so every rule is fast and unit-tested.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const SHARE_GRANT_TYPES = ['friend', 'tester', 'collaborator'] as const;
export type ShareGrantType = (typeof SHARE_GRANT_TYPES)[number];

export const MAX_SHARES_PER_GAME = 50;
export const MAX_SHARE_EXPIRY_DAYS = 90;

export const MODERATION_DECISIONS = ['approve', 'reject', 'unpublish', 'archive'] as const;
export type ModerationDecisionAction = (typeof MODERATION_DECISIONS)[number];

export const REVIEW_SUBMISSION_ACTIONS = ['submit', 'withdraw'] as const;
export type ReviewSubmissionAction = (typeof REVIEW_SUBMISSION_ACTIONS)[number];

export const REPORT_CATEGORIES = [
  'safety',
  'copyright',
  'broken',
  'harassment',
  'spam',
  'other',
] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

export const REPORT_STATUSES = ['open', 'reviewing', 'resolved', 'dismissed'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const MAX_DAILY_REPORTS_PER_USER = 10;
export const MAX_PLAY_EVENT_DURATION_MS = 3_600_000; // 1 hour cap per ping

type Obj = Record<string, unknown>;
function asObject(raw: unknown): Obj | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  return raw as Obj;
}

function onlyAllowedKeys(obj: Obj, allowed: readonly string[]): boolean {
  return Object.keys(obj).every((k) => allowed.includes(k));
}

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

/** #35: Parse owner friend-share grant request. */
export interface ShareGrantInput {
  readonly email: string;
  readonly grantType: ShareGrantType;
  readonly expiresInDays: number | null;
}

export function parseShareGrantInput(raw: unknown): ShareGrantInput | null {
  const obj = asObject(raw);
  if (!obj || !onlyAllowedKeys(obj, ['email', 'grantType', 'expiresInDays'])) return null;
  if (typeof obj.email !== 'string') return null;
  const email = obj.email.trim().toLowerCase();
  if (email.length < 3 || email.length > 254 || !EMAIL_RE.test(email)) return null;

  const grantTypeRaw = obj.grantType ?? 'friend';
  if (
    typeof grantTypeRaw !== 'string' ||
    !(SHARE_GRANT_TYPES as readonly string[]).includes(grantTypeRaw)
  ) {
    return null;
  }

  let expiresInDays: number | null = null;
  if (obj.expiresInDays !== undefined && obj.expiresInDays !== null && obj.expiresInDays !== '') {
    if (
      typeof obj.expiresInDays !== 'number' ||
      !Number.isInteger(obj.expiresInDays) ||
      obj.expiresInDays < 1 ||
      obj.expiresInDays > MAX_SHARE_EXPIRY_DAYS
    ) {
      return null;
    }
    expiresInDays = obj.expiresInDays;
  }

  return {
    email,
    grantType: grantTypeRaw as ShareGrantType,
    expiresInDays,
  };
}

/** #35: Parse revoke share request. */
export function parseRevokeShareInput(raw: unknown): { readonly userId: string } | null {
  const obj = asObject(raw);
  if (!obj || !onlyAllowedKeys(obj, ['userId']) || !isUuid(obj.userId)) return null;
  return { userId: obj.userId };
}

/** Mask recipient email when displaying grants so full PII isn't needlessly echoed. */
export function maskEmail(email: string | null | undefined): string {
  if (!email) return 'Account';
  const at = email.indexOf('@');
  if (at <= 1) return '***' + (at >= 0 ? email.slice(at) : '');
  const local = email.slice(0, at);
  const domain = email.slice(at);
  return local.slice(0, 2) + '***' + domain;
}

/** #37: Parse player rating submission (1..5 integer). */
export function parseRatingInput(raw: unknown): { readonly rating: number } | null {
  const obj = asObject(raw);
  if (!obj || !onlyAllowedKeys(obj, ['rating'])) return null;
  if (
    typeof obj.rating !== 'number' ||
    !Number.isInteger(obj.rating) ||
    obj.rating < 1 ||
    obj.rating > 5
  ) {
    return null;
  }
  return { rating: obj.rating };
}

/** #37: Parse bounded play-session telemetry ping. */
export function parsePlayEventInput(raw: unknown): { readonly durationMs: number } | null {
  const obj = asObject(raw);
  if (!obj || !onlyAllowedKeys(obj, ['durationMs'])) return null;
  const duration = obj.durationMs ?? 0;
  if (
    typeof duration !== 'number' ||
    !Number.isInteger(duration) ||
    duration < 0 ||
    duration > MAX_PLAY_EVENT_DURATION_MS
  ) {
    return null;
  }
  return { durationMs: duration };
}

/** #38: Parse creator review-queue action (submit draft for review or withdraw). */
export function parseReviewSubmissionInput(
  raw: unknown,
): { readonly action: ReviewSubmissionAction } | null {
  const obj = asObject(raw);
  if (!obj || !onlyAllowedKeys(obj, ['action'])) return null;
  if (
    typeof obj.action !== 'string' ||
    !(REVIEW_SUBMISSION_ACTIONS as readonly string[]).includes(obj.action)
  ) {
    return null;
  }
  return { action: obj.action as ReviewSubmissionAction };
}

/** #38: Parse admin moderation decision. */
export interface ModerationDecisionInput {
  readonly decision: ModerationDecisionAction;
  readonly revisionId: string | null;
  readonly reason: string | null;
}

export function parseModerationDecisionInput(raw: unknown): ModerationDecisionInput | null {
  const obj = asObject(raw);
  if (!obj || !onlyAllowedKeys(obj, ['decision', 'revisionId', 'reason'])) return null;
  if (
    typeof obj.decision !== 'string' ||
    !(MODERATION_DECISIONS as readonly string[]).includes(obj.decision)
  ) {
    return null;
  }
  const decision = obj.decision as ModerationDecisionAction;

  let revisionId: string | null = null;
  if (obj.revisionId !== undefined && obj.revisionId !== null && obj.revisionId !== '') {
    if (!isUuid(obj.revisionId)) return null;
    revisionId = obj.revisionId;
  }
  // Approving a game for public release MUST pin a concrete immutable revision UUID.
  if (decision === 'approve' && !revisionId) return null;

  let reason: string | null = null;
  if (obj.reason !== undefined && obj.reason !== null) {
    if (typeof obj.reason !== 'string') return null;
    const trimmed = obj.reason.trim();
    if (trimmed.length > 500) return null;
    reason = trimmed.length > 0 ? trimmed : null;
  }
  // Rejecting or unpublishing requires an explicit reason for creator/audit clarity.
  if ((decision === 'reject' || decision === 'unpublish') && (!reason || reason.length < 5)) {
    return null;
  }

  return { decision, revisionId, reason };
}

/** #39: Parse user abuse/safety/broken game report submission. */
export interface ReportSubmissionInput {
  readonly category: ReportCategory;
  readonly details: string;
}

export function parseReportSubmissionInput(raw: unknown): ReportSubmissionInput | null {
  const obj = asObject(raw);
  if (!obj || !onlyAllowedKeys(obj, ['category', 'details'])) return null;
  if (
    typeof obj.category !== 'string' ||
    !(REPORT_CATEGORIES as readonly string[]).includes(obj.category)
  ) {
    return null;
  }
  if (typeof obj.details !== 'string') return null;
  const details = obj.details.trim();
  if (details.length < 10 || details.length > 1000) return null;
  return {
    category: obj.category as ReportCategory,
    details,
  };
}

/** #39: Parse admin report status update. */
export interface ReportResolutionInput {
  readonly status: 'reviewing' | 'resolved' | 'dismissed';
  readonly resolutionNote: string | null;
  readonly unpublishGame: boolean;
}

export function parseReportResolutionInput(raw: unknown): ReportResolutionInput | null {
  const obj = asObject(raw);
  if (!obj || !onlyAllowedKeys(obj, ['status', 'resolutionNote', 'unpublishGame'])) return null;
  if (
    typeof obj.status !== 'string' ||
    !['reviewing', 'resolved', 'dismissed'].includes(obj.status)
  ) {
    return null;
  }

  let resolutionNote: string | null = null;
  if (obj.resolutionNote !== undefined && obj.resolutionNote !== null) {
    if (typeof obj.resolutionNote !== 'string') return null;
    const trimmed = obj.resolutionNote.trim();
    if (trimmed.length > 500) return null;
    resolutionNote = trimmed.length > 0 ? trimmed : null;
  }

  const unpublishGame = obj.unpublishGame === true;
  if (obj.unpublishGame !== undefined && typeof obj.unpublishGame !== 'boolean') return null;
  // Unpublishing through a report is only permitted when resolving a valid report with a note.
  if (unpublishGame && (obj.status !== 'resolved' || !resolutionNote || resolutionNote.length < 5)) {
    return null;
  }

  return {
    status: obj.status as ReportResolutionInput['status'],
    resolutionNote,
    unpublishGame,
  };
}

/** Pure state check: may a creator submit/withdraw a game for moderation review? */
export function canCreatorSubmitForReview(status: string, visibility: string): boolean {
  return visibility === 'private' && status === 'draft';
}

export function canCreatorWithdrawReview(status: string, visibility: string): boolean {
  return visibility === 'private' && status === 'review_pending';
}

/** Format milliseconds into concise human-readable duration (e.g. "2h 15m", "14m", "<1m"). */
export function formatPlaytime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0m';
  const totalMinutes = Math.floor(ms / 60_000);
  if (totalMinutes < 1) return '<1m';
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
}
