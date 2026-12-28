export const DEFAULT_ACCOUNT_CLOUD_BYTES = 10 * 1024 * 1024;
export const DEFAULT_CLOUD_GAME_LIMIT = 5;
export const DEFAULT_CLOUD_SNAPSHOT_MAX_BYTES = 256 * 1024;

export type SemanticChipColor = 'default' | 'accent' | 'success' | 'warning' | 'danger';
export type SemanticAlertStatus = 'default' | 'warning' | 'danger';

export interface CloudQuotaSummary {
  usedBytes: number;
  maxAccountBytes: number;
  remainingBytes: number;
  usedPercent: number;
  snapshotCount: number;
  maxGameSnapshots: number;
  remainingSnapshots: number;
  nearLimit: boolean;
  atLimit: boolean;
  chipColor: SemanticChipColor;
  statusLabel: string;
}

export function summarizeCloudQuota(
  usedBytes: number,
  snapshotCount: number,
  maxAccountBytes = DEFAULT_ACCOUNT_CLOUD_BYTES,
  maxGameSnapshots = DEFAULT_CLOUD_GAME_LIMIT,
): CloudQuotaSummary {
  const safeMaxBytes = Math.max(1, Math.floor(maxAccountBytes));
  const safeMaxSnapshots = Math.max(1, Math.floor(maxGameSnapshots));
  const clampedUsed = Math.max(0, Math.min(safeMaxBytes, Math.floor(usedBytes)));
  const clampedCount = Math.max(0, Math.min(safeMaxSnapshots, Math.floor(snapshotCount)));
  const remainingBytes = Math.max(0, safeMaxBytes - clampedUsed);
  const remainingSnapshots = Math.max(0, safeMaxSnapshots - clampedCount);
  const usedPercent = Math.min(100, Math.round((clampedUsed / safeMaxBytes) * 100));
  const atLimit = clampedUsed >= safeMaxBytes || clampedCount >= safeMaxSnapshots;
  const nearLimit = !atLimit && (usedPercent >= 80 || clampedCount >= safeMaxSnapshots - 1);

  if (atLimit) {
    return {
      usedBytes: clampedUsed,
      maxAccountBytes: safeMaxBytes,
      remainingBytes,
      usedPercent,
      snapshotCount: clampedCount,
      maxGameSnapshots: safeMaxSnapshots,
      remainingSnapshots,
      nearLimit: false,
      atLimit: true,
      chipColor: 'danger',
      statusLabel: clampedCount >= safeMaxSnapshots ? '5/5 game limit reached' : 'Account quota full',
    };
  }

  if (nearLimit) {
    return {
      usedBytes: clampedUsed,
      maxAccountBytes: safeMaxBytes,
      remainingBytes,
      usedPercent,
      snapshotCount: clampedCount,
      maxGameSnapshots: safeMaxSnapshots,
      remainingSnapshots,
      nearLimit: true,
      atLimit: false,
      chipColor: 'warning',
      statusLabel: 'Near cloud limit',
    };
  }

  return {
    usedBytes: clampedUsed,
    maxAccountBytes: safeMaxBytes,
    remainingBytes,
    usedPercent,
    snapshotCount: clampedCount,
    maxGameSnapshots: safeMaxSnapshots,
    remainingSnapshots,
    nearLimit: false,
    atLimit: false,
    chipColor: 'success',
    statusLabel: 'Within quota',
  };
}

export interface SyncStatusPresentation {
  chipColor: SemanticChipColor;
  badgeLabel: string;
  alertStatus: SemanticAlertStatus | null;
}

export function classifySyncStatus(statusKey: string | null, enabled: boolean): SyncStatusPresentation {
  if (!enabled || statusKey === 'disabled') {
    return { chipColor: 'default', badgeLabel: 'Off', alertStatus: null };
  }
  switch (statusKey) {
    case 'synced':
    case 'idle':
      return { chipColor: 'success', badgeLabel: 'Synced', alertStatus: null };
    case 'offline':
      return { chipColor: 'warning', badgeLabel: 'Offline', alertStatus: 'warning' };
    case 'pending':
    case 'throttled':
      return { chipColor: 'warning', badgeLabel: 'Pending', alertStatus: null };
    case 'quota':
      return { chipColor: 'danger', badgeLabel: 'Quota full', alertStatus: 'danger' };
    case 'rate-limited':
      return { chipColor: 'danger', badgeLabel: 'Rate limited', alertStatus: 'warning' };
    case 'unavailable':
      return { chipColor: 'danger', badgeLabel: 'Unavailable', alertStatus: 'warning' };
    case 'retired':
    case 'cancelled':
      return { chipColor: 'default', badgeLabel: 'Paused', alertStatus: null };
    default:
      return { chipColor: 'accent', badgeLabel: 'On', alertStatus: null };
  }
}

export type CloudComparisonStatus = 'conflict' | 'different-slot' | 'same' | 'metadata-changed';
export type CloudCompatibilityLabel = 'Compatible' | 'Incompatible' | 'Unknown compatibility';

export interface ConflictActionPlan {
  isConflict: boolean;
  canRestoreAndPlay: boolean;
  canKeepBoth: boolean;
  showKeepLocal: boolean;
  canCancel: boolean;
  compatibilityColor: SemanticChipColor;
  compatibilityHint: string | null;
}

export function resolveConflictActions(
  comparisonStatus: CloudComparisonStatus,
  compatibility: CloudCompatibilityLabel,
): ConflictActionPlan {
  const isConflict = comparisonStatus === 'conflict';
  const canRestoreAndPlay = compatibility === 'Compatible';
  const compatibilityColor: SemanticChipColor =
    compatibility === 'Compatible'
      ? 'success'
      : compatibility === 'Incompatible'
        ? 'danger'
        : 'warning';

  const compatibilityHint =
    compatibility === 'Incompatible'
      ? 'This cloud save targets a different save schema or hardware profile. You can still save an independent copy without replacing your active run.'
      : compatibility === 'Unknown compatibility'
        ? 'Revision provenance is missing for this legacy cloud copy. Save a copy to preserve it safely without replacing your active run.'
        : null;

  return {
    isConflict,
    canRestoreAndPlay,
    canKeepBoth: true,
    showKeepLocal: isConflict,
    canCancel: true,
    compatibilityColor,
    compatibilityHint,
  };
}
