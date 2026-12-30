'use client';

const THUMB_STORAGE_PREFIX = 'slopboy:v2:thumb:v1:';
const MAX_THUMB_LENGTH = 96_000;

export interface RealRatingSummary {
  readonly averageRating: number;
  readonly ratingCount: number;
  readonly userRating: number | null;
  readonly playCount?: number;
  readonly totalPlaytimeMs?: number;
  readonly isOwner?: boolean;
}

export type RatingMutationResult =
  | { readonly ok: true; readonly summary: RealRatingSummary }
  | {
      readonly ok: false;
      readonly code: 'UNAUTHENTICATED' | 'FORBIDDEN' | 'RATING_NOT_ALLOWED' | 'NOT_FOUND' | 'ERROR';
      readonly message: string;
    };

const thumbListeners = new Set<() => void>();

function notifyThumbListeners() {
  for (const listener of thumbListeners) listener();
}

export function subscribeThumbnails(listener: () => void): () => void {
  thumbListeners.add(listener);
  return () => {
    thumbListeners.delete(listener);
  };
}

function mapRatingError(status: number, errorCode?: string): RatingMutationResult {
  if (status === 401 || errorCode === 'UNAUTHENTICATED') {
    return { ok: false, code: 'UNAUTHENTICATED', message: 'Sign in to rate games.' };
  }
  if (errorCode === 'RATING_NOT_ALLOWED') {
    return { ok: false, code: 'RATING_NOT_ALLOWED', message: 'Creators cannot rate their own games.' };
  }
  if (status === 403 || errorCode === 'FORBIDDEN') {
    return { ok: false, code: 'FORBIDDEN', message: 'Verify your email to rate games.' };
  }
  if (status === 404 || errorCode === 'NOT_FOUND') {
    return { ok: false, code: 'NOT_FOUND', message: 'This game is not available for rating.' };
  }
  return { ok: false, code: 'ERROR', message: 'Could not save your rating right now. Please try again.' };
}

export async function submitGameRating(gameId: string, stars: number): Promise<RatingMutationResult> {
  const rating = Math.max(1, Math.min(5, Math.round(stars)));
  try {
    const response = await fetch(`/api/games/${encodeURIComponent(gameId)}/ratings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rating }),
    });
    const payload = (await response.json().catch(() => null)) as
      | { summary?: RealRatingSummary; error?: string }
      | null;
    if (!response.ok || !payload?.summary) {
      return mapRatingError(response.status, payload?.error);
    }
    return { ok: true, summary: payload.summary };
  } catch {
    return { ok: false, code: 'ERROR', message: 'Network error while saving your rating.' };
  }
}

export async function clearGameRating(gameId: string): Promise<RatingMutationResult> {
  try {
    const response = await fetch(`/api/games/${encodeURIComponent(gameId)}/ratings`, {
      method: 'DELETE',
    });
    const payload = (await response.json().catch(() => null)) as
      | { summary?: RealRatingSummary; error?: string }
      | null;
    if (!response.ok || !payload?.summary) {
      return mapRatingError(response.status, payload?.error);
    }
    return { ok: true, summary: payload.summary };
  } catch {
    return { ok: false, code: 'ERROR', message: 'Network error while removing your rating.' };
  }
}

export function readCapturedThumbnail(gameId: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(THUMB_STORAGE_PREFIX + gameId);
    if (raw && raw.startsWith('data:image/png;base64,') && raw.length <= MAX_THUMB_LENGTH) {
      return raw;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveCapturedThumbnail(gameId: string, dataUrl: string): void {
  if (typeof window === 'undefined') return;
  if (!dataUrl.startsWith('data:image/png;base64,') || dataUrl.length > MAX_THUMB_LENGTH) return;
  try {
    window.localStorage.setItem(THUMB_STORAGE_PREFIX + gameId, dataUrl);
    notifyThumbListeners();
  } catch {
    // Ignore storage quota / privacy errors
  }
}
