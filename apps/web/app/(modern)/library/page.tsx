import V2GameLibrary from '../../../components/v2/V2GameLibrary';
import {currentSubject} from '@/lib/auth/server';
import {readProfile} from '@/lib/auth/database';
import {cloudStorageReady,canUseCloudBackups} from '@/server/cloud-backup-storage';
import {getCachedPublicCatalog} from '@/server/catalog-cache';

export const dynamic = 'force-dynamic';

type RawSearchParams = Record<string, string | string[] | undefined>;

function parseRawCsv(params: RawSearchParams, primaryKey: string, aliasKey?: string): string[] {
  const raw: string[] = [];
  const pushVal = (v: string | string[] | undefined) => {
    if (typeof v === 'string') raw.push(...v.split(','));
    else if (Array.isArray(v)) {
      for (const item of v) raw.push(...item.split(','));
    }
  };
  pushVal(params[primaryKey]);
  if (aliasKey) pushVal(params[aliasKey]);
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const trimmed = item.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      unique.push(trimmed);
    }
  }
  return unique;
}

function firstParam(value: string | string[] | undefined): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value[0] ?? '';
  return '';
}

export default async function LibraryPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const [resolvedSearch, cachedCatalog, cloudEnabled] = await Promise.all([
    searchParams,
    getCachedPublicCatalog(24),
    (async () => {
      if (!cloudStorageReady()) return false;
      try {
        const subject = await currentSubject();
        if (subject?.emailVerified) {
          return canUseCloudBackups((await readProfile(subject))?.role);
        }
      } catch {
        /* Fail closed; offline library remains available. */
      }
      return false;
    })(),
  ]);

  return (
    <V2GameLibrary
      cloudBackupsEnabled={cloudEnabled}
      initialCatalog={
        cachedCatalog
          ? {
              games: cachedCatalog.games,
              nextCursor: cachedCatalog.nextCursor,
              etag: cachedCatalog.etag,
            }
          : null
      }
      initialFilters={{
        devices: parseRawCsv(resolvedSearch, 'devices', 'device'),
        engines: parseRawCsv(resolvedSearch, 'engines', 'engine'),
        genres: parseRawCsv(resolvedSearch, 'genres', 'genre'),
        sort: firstParam(resolvedSearch.sort),
        q: firstParam(resolvedSearch.q),
      }}
    />
  );
}
