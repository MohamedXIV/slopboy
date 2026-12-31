import {Suspense} from 'react';
import V2GameLibrary from '../../../components/v2/V2GameLibrary';
import {currentSubject} from '@/lib/auth/server';
import {readProfile} from '@/lib/auth/database';
import {cloudStorageReady,canUseCloudBackups} from '@/server/cloud-backup-storage';
import {getCachedPublicCatalog} from '@/server/catalog-cache';

export const dynamic = 'force-dynamic';

export default async function LibraryPage(){
  let enabled=false;
  const [cachedCatalog, cloudEnabled] = await Promise.all([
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
  enabled = cloudEnabled;

  return (
    <Suspense fallback={null}>
      <V2GameLibrary
        cloudBackupsEnabled={enabled}
        initialCatalog={cachedCatalog ? {
          games: cachedCatalog.games,
          nextCursor: cachedCatalog.nextCursor,
          etag: cachedCatalog.etag,
        } : null}
      />
    </Suspense>
  );
}
