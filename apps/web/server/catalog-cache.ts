import { createHash } from 'node:crypto';
import { revalidateTag, unstable_cache } from 'next/cache';
import {
  catalogDatabaseConfigured,
  listPublicCatalog,
  type CatalogGameMetadata,
} from './catalog-data';

export const PUBLIC_CATALOG_CACHE_TAG = 'public-catalog';

export interface CachedPublicCatalogResult {
  readonly games: CatalogGameMetadata[];
  readonly nextCursor: string | null;
  readonly etag: string;
}

export function computeCatalogEtag(
  games: readonly CatalogGameMetadata[],
  nextCursor: string | null,
): string {
  const hash = createHash('sha256');
  for (const g of games) {
    hash.update(
      `${g.id}|${g.updatedAt}|${g.playCount}|${g.ratingCount}|${g.averageRating.toFixed(3)}|${g.userRating ?? ''};`,
    );
  }
  hash.update(`next:${nextCursor ?? ''}`);
  return `W/"${hash.digest('hex').slice(0, 20)}"`;
}

const readCachedDefaultCatalog = unstable_cache(
  async (limit: number): Promise<CachedPublicCatalogResult> => {
    const result = await listPublicCatalog({ limit, cursor: null }, null);
    return {
      games: result.games,
      nextCursor: result.nextCursor,
      etag: computeCatalogEtag(result.games, result.nextCursor),
    };
  },
  ['slopboy-public-catalog-v1'],
  {
    tags: [PUBLIC_CATALOG_CACHE_TAG],
    revalidate: 300,
  },
);

/**
 * Returns the cached first page of the public catalog (zero Postgres roundtrips on cache hit).
 * Falls back cleanly to null when DATABASE_URL is unavailable.
 */
export async function getCachedPublicCatalog(
  limit = 24,
): Promise<CachedPublicCatalogResult | null> {
  if (!catalogDatabaseConfigured()) return null;
  try {
    return await readCachedDefaultCatalog(limit);
  } catch {
    return null;
  }
}

/**
 * Invalidates the cached public catalog whenever a game, rating, or play count changes in Postgres.
 */
export function revalidatePublicCatalog(): void {
  try {
    revalidateTag(PUBLIC_CATALOG_CACHE_TAG, 'max');
  } catch {
    // Safe no-op outside Next.js request/runtime context (e.g. unit tests).
  }
}
