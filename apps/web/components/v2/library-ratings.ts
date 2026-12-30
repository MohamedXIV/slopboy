'use client';

const RATINGS_STORAGE_KEY = 'slopboy:v2:ratings:v1';
const THUMB_STORAGE_PREFIX = 'slopboy:v2:thumb:v1:';
const MAX_THUMB_LENGTH = 96_000;

export interface GameRatingSummary {
  readonly average: number;
  readonly count: number;
  readonly userRating: number | null;
}

const BASELINE_RATINGS: Readonly<Record<string, { readonly average: number; readonly count: number }>> = {
  // KAPLAY Multi-Gen Showcases
  'f8a1c3d5-4e62-4b97-8c14-9e2a5f38b712': { average: 4.8, count: 19 }, // Pocket Pulse
  'd5e2a4b8-9c13-4f76-a208-7b3e6d91c405': { average: 4.9, count: 31 }, // Neon Drift
  'e6f9b3c4-7a28-4d51-b936-8d4c2a70e507': { average: 4.9, count: 27 }, // Prism Realm
  'b4c8e1f2-3a7d-4e91-9b52-8f60a1c3d401': { average: 4.7, count: 24 }, // Crypt Blade
  'c7f3a9d1-8e25-4b6c-8a41-5e9d2c70b603': { average: 4.6, count: 22 }, // Sky Climber
  '39b1f7c2-9a4d-45e8-b8c1-6204d9c3a810': { average: 4.4, count: 18 }, // Gem Miner
  '7a4e2c18-5f3b-4d90-a612-8b3d1e4f9c20': { average: 4.5, count: 16 }, // Star Hopper
  // Curated Pixel-v1 Catalog
  '5b0edbf4-644d-43f4-9ad3-5506eacd05d3': { average: 4.5, count: 34 }, // Tiny Catcher
  'f8067e25-7c16-4e9d-b496-69b1b8fe7ccc': { average: 4.7, count: 29 }, // Star Patrol
  '3ce74eec-ca3c-484b-8d16-2af4840c539b': { average: 4.3, count: 21 }, // Circuit Slide
};

const ratingListeners = new Set<() => void>();
const thumbListeners = new Set<() => void>();
let cachedRatingsRaw: string | null = null;
let cachedRatingsMap: Readonly<Record<string, number>> = {};

function notifyRatingListeners() {
  for (const listener of ratingListeners) listener();
}

function notifyThumbListeners() {
  for (const listener of thumbListeners) listener();
}

export function subscribeRatings(listener: () => void): () => void {
  ratingListeners.add(listener);
  return () => {
    ratingListeners.delete(listener);
  };
}

export function subscribeThumbnails(listener: () => void): () => void {
  thumbListeners.add(listener);
  return () => {
    thumbListeners.delete(listener);
  };
}

export function readUserRatingsSnapshot(): Readonly<Record<string, number>> {
  if (typeof window === 'undefined') return cachedRatingsMap;
  try {
    const raw = window.localStorage.getItem(RATINGS_STORAGE_KEY);
    if (raw === cachedRatingsRaw) return cachedRatingsMap;
    cachedRatingsRaw = raw;
    if (!raw) {
      cachedRatingsMap = {};
      return cachedRatingsMap;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      cachedRatingsMap = {};
      return cachedRatingsMap;
    }
    const next: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5) {
        next[key] = value;
      }
    }
    cachedRatingsMap = next;
    return cachedRatingsMap;
  } catch {
    return cachedRatingsMap;
  }
}

export function getServerRatingsSnapshot(): Readonly<Record<string, number>> {
  return {};
}

export function setUserGameRating(gameId: string, stars: number): void {
  if (typeof window === 'undefined') return;
  const clamped = Math.max(1, Math.min(5, Math.round(stars)));
  const current = readUserRatingsSnapshot();
  const next = { ...current, [gameId]: clamped };
  try {
    const serialized = JSON.stringify(next);
    window.localStorage.setItem(RATINGS_STORAGE_KEY, serialized);
    cachedRatingsRaw = serialized;
    cachedRatingsMap = next;
    notifyRatingListeners();
  } catch {
    // Ignore storage quota / privacy errors
  }
}

export function getGameRatingSummary(
  gameId: string,
  userRatings: Readonly<Record<string, number>>,
): GameRatingSummary {
  const baseline = BASELINE_RATINGS[gameId];
  const userRating = userRatings[gameId] ?? null;
  if (!baseline && userRating === null) {
    return { average: 0, count: 0, userRating: null };
  }
  if (!baseline && userRating !== null) {
    return { average: userRating, count: 1, userRating };
  }
  if (baseline && userRating === null) {
    return { average: baseline.average, count: baseline.count, userRating: null };
  }
  const totalScore = baseline.average * baseline.count + (userRating ?? 0);
  const count = baseline.count + 1;
  return {
    average: Math.round((totalScore / count) * 10) / 10,
    count,
    userRating,
  };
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
