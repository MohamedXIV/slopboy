# Dynamic PWA / Offline Cartridges & Guest Save Regression (#40)

## Overview
Slopboy replaces static `apps/web/out` precaching with a versioned Service Worker (`tools/offline-worker-source.js`, built by `tools/build-offline.ts`) that caches only the public app shell and explicitly user-installed immutable public cartridges while leaving guest IndexedDB saves untouched.

## Cache Isolation & Privacy Guarantees
- **No cross-user or private data caching**:
  - Every Service Worker network fetch uses `credentials: 'omit'` and `redirect: 'error'`.
  - Public shell routes (`/` and `/library`) are cached only when the server explicitly sets `X-Slopboy-Offline-Public: 1`.
  - `/api/*`, `/dashboard*`, `/admin*`, `/manage*`, `/auth*`, RSC/prefetch requests (`RSC`, `Next-Router-Prefetch`, `Next-Router-State-Tree`), and any URL with query parameters (signed URLs) bypass persistent caching (`apps/web/lib/offline-cache-policy.ts`).
- **Immutable cartridge verification**:
  - Per-game install (`SL_OP_INSTALL`) validates UUIDs, checks gzip header magic bytes and `MAX_CARTRIDGE_BYTES` (1 MiB), and verifies SHA-256 digests on `/cartridges/by-sha256/<sha256>.slop` before committing to `slopboy-games-v3`.
  - Removing a game (`SL_OP_REMOVE`) writes a version-stable tombstone (`/__offline_game_removed__/<id>`) so removed games never resurrect on Service Worker reactivation.
- **Guest IndexedDB save safety**:
  - Neither Service Worker activation, cache clearing, nor per-game uninstall ever deletes guest IndexedDB save databases (`slopboy-local-saves`).

## Update & Rollback Procedure
- On SW activation, `planCacheCleanup` removes stale `slopboy-shell-v3-*` and `slopboy-hashed-assets-v3-*` caches while preserving `slopboy-games-v3`, `slopboy-installed-index-v3`, `slopboy-installed-assets-v3`, and legacy `slopboy-static-*` caches for safe rollback.
- Reverting this PR restores `OfflineInstallControl.tsx` without modifying the Service Worker release format or any user-installed games/saves.
