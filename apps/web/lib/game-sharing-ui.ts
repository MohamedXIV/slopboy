/**
 * Pure UI helpers for private friend access grants & creator management (#35).
 *
 * Security invariants:
 * - Never exposes raw friend email addresses (always relies on server maskedEmail).
 * - Clearly distinguishes active, expiring-soon, expired, and no-expiry grants.
 */

export interface ShareGrantEntry {
  readonly userId: string;
  readonly displayName: string;
  readonly maskedEmail: string;
  readonly grantType: string;
  readonly createdAt: string;
  readonly expiresAt: string | null;
}

export type ShareChipTone = 'default' | 'accent' | 'success' | 'warning' | 'danger';

export interface ShareExpiryStatus {
  readonly label: string;
  readonly tone: ShareChipTone;
  readonly expired: boolean;
  readonly daysLeft: number | null;
}

export function shareExpiryStatus(
  expiresAt: string | null,
  nowMs = Date.now(),
): ShareExpiryStatus {
  if (!expiresAt) {
    return {
      label: 'No expiry',
      tone: 'default',
      expired: false,
      daysLeft: null,
    };
  }
  const parsed = Date.parse(expiresAt);
  if (!Number.isFinite(parsed)) {
    return {
      label: 'Scheduled expiry',
      tone: 'default',
      expired: false,
      daysLeft: null,
    };
  }
  const diffMs = parsed - nowMs;
  if (diffMs <= 0) {
    return {
      label: 'Expired',
      tone: 'danger',
      expired: true,
      daysLeft: 0,
    };
  }
  const daysLeft = Math.ceil(diffMs / 86_400_000);
  if (daysLeft <= 3) {
    return {
      label: `Expiring in ${daysLeft}d`,
      tone: 'warning',
      expired: false,
      daysLeft,
    };
  }
  return {
    label: `${daysLeft}d remaining`,
    tone: 'success',
    expired: false,
    daysLeft,
  };
}

export function shareRoleDescription(grantType: string): string {
  switch (grantType.toLowerCase()) {
    case 'tester':
      return 'Pre-release tester access to this private game.';
    case 'reviewer':
      return 'Private review access without public catalog visibility.';
    default:
      return 'Private play & metadata access while the game stays unlisted.';
  }
}

export function filterShareGrants<T extends ShareGrantEntry>(
  shares: readonly T[],
  query: string,
): readonly T[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return shares;
  return shares.filter((item) =>
    `${item.displayName} ${item.maskedEmail} ${item.grantType}`.toLowerCase().includes(normalized),
  );
}

export function formatAverageSession(playCount: number, totalPlaytimeMs: number): string {
  if (playCount <= 0 || totalPlaytimeMs <= 0) return '—';
  const avgMs = Math.round(totalPlaytimeMs / playCount);
  const mins = Math.floor(avgMs / 60_000);
  if (mins < 1) return '<1m avg';
  if (mins < 60) return `${mins}m avg`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}h ${rem}m avg` : `${hrs}h avg`;
}
