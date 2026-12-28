import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {
  isCacheablePublicPath,
  OFFLINE_CACHE_PREFIXES,
  planCacheCleanup,
  shouldPreserveOnCacheClear,
} from '../apps/web/lib/offline-cache-policy.ts';

test('#40 cacheable path policy allows public shell & immutable cartridges and blocks private/signed URLs', () => {
  assert.equal(isCacheablePublicPath('/'), true);
  assert.equal(isCacheablePublicPath('/library'), true);
  assert.equal(isCacheablePublicPath('/manifest.webmanifest'), true);
  assert.equal(isCacheablePublicPath('/_next/static/chunks/app-1234.js'), true);
  assert.equal(isCacheablePublicPath('/cartridges/star-hopper.slop'), true);
  assert.equal(
    isCacheablePublicPath('/cartridges/by-sha256/' + 'a'.repeat(64) + '.slop'),
    true,
  );

  // Private routes and signed URLs must NEVER enter shared SW cache
  for (const [path, search] of [
    ['/api/account/games', ''],
    ['/api/manage/games/123/staged-artifacts', ''],
    ['/dashboard', ''],
    ['/admin', ''],
    ['/manage/123/preview', ''],
    ['/auth/sign-in', ''],
    ['/cartridges/star-hopper.slop', '?sig=deadbeef'],
    ['/library', '?token=secret'],
  ] as const) {
    assert.equal(isCacheablePublicPath(path, search), false, `${path}${search}`);
  }
});

test('#40 SW cache cleanup removes stale versioned shells while preserving installed games and rollback caches', () => {
  const activeShell = `${OFFLINE_CACHE_PREFIXES.shell}newrel01`;
  const activeAssets = `${OFFLINE_CACHE_PREFIXES.hashedAssets}newrel01`;
  const keys = [
    activeShell,
    activeAssets,
    `${OFFLINE_CACHE_PREFIXES.shell}oldrel00`,
    `${OFFLINE_CACHE_PREFIXES.hashedAssets}oldrel00`,
    OFFLINE_CACHE_PREFIXES.installedGames,
    OFFLINE_CACHE_PREFIXES.installedIndex,
    OFFLINE_CACHE_PREFIXES.installedAssets,
    `${OFFLINE_CACHE_PREFIXES.legacyStaticRollback}v1`,
  ];

  const plan = planCacheCleanup(keys, activeShell, activeAssets);
  assert.deepEqual(plan.deleteKeys, [
    `${OFFLINE_CACHE_PREFIXES.shell}oldrel00`,
    `${OFFLINE_CACHE_PREFIXES.hashedAssets}oldrel00`,
  ]);
  assert.ok(plan.preserveKeys.includes(OFFLINE_CACHE_PREFIXES.installedGames));
  assert.ok(plan.preserveKeys.includes(OFFLINE_CACHE_PREFIXES.installedIndex));
  assert.ok(plan.preserveKeys.includes(`${OFFLINE_CACHE_PREFIXES.legacyStaticRollback}v1`));
});

test('#40 guest IndexedDB saves are always preserved and SW enforces omit-credentials + SHA-256 verification', async () => {
  assert.equal(shouldPreserveOnCacheClear('slopboy-local-saves'), true);
  assert.equal(shouldPreserveOnCacheClear('slopboy-save-slots'), true);
  assert.equal(shouldPreserveOnCacheClear('slopboy-static-v1'), true);
  assert.equal(shouldPreserveOnCacheClear('slopboy-shell-v3-old'), false);

  const workerSource = await readFile(
    new URL('../tools/offline-worker-source.js', import.meta.url),
    'utf8',
  );
  assert.match(workerSource, /credentials:'omit'/);
  assert.match(workerSource, /X-Slopboy-Offline-Public/);
  assert.match(workerSource, /crypto\.subtle\.digest\('SHA-256'/);
  assert.match(workerSource, /REMOVED\+id/);
  assert.ok(!workerSource.includes('indexedDB.deleteDatabase'));
});
