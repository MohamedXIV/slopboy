/**
 * Pure PWA/offline cache isolation, cleanup, and guest-save safety contract (#40).
 *
 * Security & privacy invariants:
 * - Only explicitly approved public shell routes, hashed Next static assets, and
 *   immutable public cartridges may enter persistent Service Worker caches.
 * - Private account routes, API JSON, RSC payloads, and signed URLs (any query string)
 *   are NEVER cached across users.
 * - Guest IndexedDB save stores are NEVER deleted during cache cleanup or SW updates.
 */

export const OFFLINE_CACHE_PREFIXES = {
  shell: 'slopboy-shell-v3-',
  hashedAssets: 'slopboy-hashed-assets-v3-',
  installedGames: 'slopboy-games-v3',
  installedIndex: 'slopboy-installed-index-v3',
  installedAssets: 'slopboy-installed-assets-v3',
  legacyStaticRollback: 'slopboy-static-',
} as const;

const PUBLIC_SHELL_PATHS = new Set([
  '/',
  '/library',
  '/manifest.webmanifest',
  '/icons/slopboy-192.png',
  '/icons/slopboy-512.png',
]);

const STATIC_ASSET_RE = /^\/_next\/static\/[a-zA-Z0-9_/.%-]+\.(?:js|css|woff2?)$/;
const PUBLIC_CARTRIDGE_RE = /^\/cartridges\/[a-z0-9]+(?:-[a-z0-9]+)*\.slop$/;
const HASHED_CARTRIDGE_RE = /^\/cartridges\/by-sha256\/[0-9a-f]{64}\.slop$/;
const PRIVATE_ROUTE_PREFIXES = ['/api/', '/dashboard', '/admin', '/manage', '/auth'];

export function isCacheablePublicPath(pathname: string, search = ''): boolean {
  // Never cache signed URLs or query-parameterized endpoints (e.g. ?sig=, ?token=).
  if (search && search.length > 0) return false;
  if (PRIVATE_ROUTE_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return false;
  if (PUBLIC_SHELL_PATHS.has(pathname)) return true;
  if (STATIC_ASSET_RE.test(pathname)) return true;
  if (PUBLIC_CARTRIDGE_RE.test(pathname) || HASHED_CARTRIDGE_RE.test(pathname)) return true;
  return false;
}

/**
 * Determines which versioned caches to delete on SW activation while preserving
 * user-installed cartridges and legacy static rollback caches.
 */
export function planCacheCleanup(
  cacheKeys: readonly string[],
  activeShellKey: string,
  activeAssetsKey: string,
): {readonly deleteKeys: readonly string[]; readonly preserveKeys: readonly string[]} {
  const deleteKeys: string[] = [];
  const preserveKeys: string[] = [];

  for (const key of cacheKeys) {
    const isStaleShell =
      key.startsWith(OFFLINE_CACHE_PREFIXES.shell) && key !== activeShellKey;
    const isStaleAssets =
      key.startsWith(OFFLINE_CACHE_PREFIXES.hashedAssets) && key !== activeAssetsKey;

    if (isStaleShell || isStaleAssets) {
      deleteKeys.push(key);
    } else {
      preserveKeys.push(key);
    }
  }

  return {deleteKeys, preserveKeys};
}

const PROTECTED_GUEST_STORE_RE = /save|slot|backup|indexeddb/i;

/**
 * Returns true if a storage key/database belongs to guest local saves and must
 * never be cleared during offline cache reset or Service Worker updates.
 */
export function shouldPreserveOnCacheClear(storageName: string): boolean {
  return (
    PROTECTED_GUEST_STORE_RE.test(storageName) ||
    storageName.startsWith(OFFLINE_CACHE_PREFIXES.legacyStaticRollback)
  );
}
