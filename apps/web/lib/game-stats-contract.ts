/**
 * Pure statistics, rating presentation, and spoiler-safe progress contract (#37).
 *
 * Honesty & security invariants:
 * - Never fabricate main-story completion percentages for arcade or unstructured games.
 * - Untrusted game JS payloads cannot mint trusted coins, currency, XP, or verified achievements.
 */

export interface SpoilerSafeMilestone {
  readonly id: string;
  readonly label: string;
  readonly unlocked: boolean;
  readonly spoilerSafe: true;
}

export interface MilestoneProgressSummary {
  readonly hasAuthoredMilestones: boolean;
  readonly unlockedCount: number;
  readonly totalCount: number;
  /** Strictly null for arcade/unstructured games or when no milestones are authored. */
  readonly progressPercent: number | null;
}

const MAX_AUTHORED_MILESTONES = 20;
const ARCADE_GENRES = new Set(['arcade', 'shooter', 'endless', 'racing']);
const FORBIDDEN_MINTING_KEYS = new Set([
  'coins',
  'currency',
  'reward',
  'rewards',
  'xp',
  'trusted',
  'verifiedAchievement',
  'badgeGrant',
]);

export function computeAverageSessionMs(playCount: number, totalPlaytimeMs: number): number {
  if (!Number.isFinite(playCount) || !Number.isFinite(totalPlaytimeMs) || playCount <= 0 || totalPlaytimeMs <= 0) {
    return 0;
  }
  return Math.round(totalPlaytimeMs / playCount);
}

export function formatRatingLabel(averageRating: number, ratingCount: number): string {
  if (!Number.isFinite(ratingCount) || ratingCount <= 0) return 'No ratings yet';
  const clamped = Math.max(1, Math.min(5, averageRating));
  return `${clamped.toFixed(1)} / 5`;
}

export function starDescriptor(stars: number | null): string {
  switch (stars) {
    case 1:
      return '1 star · Rough';
    case 2:
      return '2 stars · Needs work';
    case 3:
      return '3 stars · Solid';
    case 4:
      return '4 stars · Great';
    case 5:
      return '5 stars · Standout';
    default:
      return 'Select a star rating';
  }
}

/**
 * Validates creator-authored non-spoiler milestone descriptors.
 * Rejects any untrusted minting fields (coins, currency, rewards, xp, trusted flags).
 */
export function validateSpoilerSafeMilestones(raw: unknown): readonly SpoilerSafeMilestone[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_AUTHORED_MILESTONES) return null;
  const seen = new Set<string>();
  const result: SpoilerSafeMilestone[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const record = item as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      if (FORBIDDEN_MINTING_KEYS.has(key)) return null;
    }
    const id = typeof record.id === 'string' ? record.id.trim() : '';
    const label = typeof record.label === 'string' ? record.label.trim() : '';
    if (!id || id.length > 48 || seen.has(id)) return null;
    if (!label || label.length > 80) return null;
    if (typeof record.unlocked !== 'boolean') return null;
    if (record.spoilerSafe !== true) return null;

    seen.add(id);
    result.push({id, label, unlocked: record.unlocked, spoilerSafe: true});
  }

  return result;
}

export function summarizeMilestones(
  milestones: readonly SpoilerSafeMilestone[],
  genre: string,
): MilestoneProgressSummary {
  if (milestones.length === 0) {
    return {
      hasAuthoredMilestones: false,
      unlockedCount: 0,
      totalCount: 0,
      progressPercent: null,
    };
  }

  const unlockedCount = milestones.filter((m) => m.unlocked).length;
  const isArcade = ARCADE_GENRES.has(genre.trim().toLowerCase());
  return {
    hasAuthoredMilestones: true,
    unlockedCount,
    totalCount: milestones.length,
    progressPercent: isArcade ? null : Math.round((unlockedCount / milestones.length) * 100),
  };
}
