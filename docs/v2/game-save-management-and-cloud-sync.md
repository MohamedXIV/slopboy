# Game Save Management & Cloud Sync (`#36`)

Implements the ADR-006 game save management and opt-in cloud sync experience while keeping guest IndexedDB saves primary and offline-first.

## Capabilities & Free-Tier Limits
- **Explicit save capabilities (`saveCapabilities: { mode, schemaVersion }`):** `none`, `persistent-data`, `auto`, `manual`, `manual-and-auto` (no genre inference; unsupported games hide progress save/load controls).
- **Free-tier operational caps (not fictional hardware limits):**
  - **10 MiB** total stored save payload per account
  - **5** cloud backup revisions per game
  - **256 KiB** maximum individual snapshot payload
- **Local storage remains primary:** Local IndexedDB autosave ring (latest 5 entries) and named permanent/manual saves always work offline for guests and signed-in players without blocking gameplay.

## Player UX & Conflict Resolution
- **In-player HeroUI v3 Save Manager (`PlayerSaveManager`, `PlayerCloudSaves`, `ManagedSyncControls`):**
  - Accessible directly from the play stage and fullscreen overlay.
  - Displays live cloud storage usage (`backups / 5` and `KiB / 10 MiB`) with semantic quota status badges (`Near cloud limit`, `5/5 game limit reached`, `Account quota full`).
  - **Conflict resolution (`CloudRestoreConfirmation`):** Never silently overwrites local or cloud progress. Shows compatibility provenance (`Compatible`, `Incompatible`, `Unknown compatibility`), Local vs. Cloud timestamps, and explicit choices: **Restore & play**, **Save a copy (Keep both)**, **Keep local**, and **Cancel**.
  - **Honest sync status (`ManagedSyncControls`):** Distinguishes `Off`, `Synced`, `Pending`, `Offline`, `Quota full`, `Rate limited`, and `Unavailable` with clear alerts confirming local saves remain safe. Server acknowledgment requires exact canonical envelope digest verification.

## Privacy, Abuse & Admin-QA Gate
- Cloud sync routes (`/api/account/cloud-sync` and `/api/account/games/[gameId]/cloud-snapshots`) remain gated behind `managedCloudEnabled(process.env)` and `role === 'admin'` until live two-account/multi-device hosted acceptance and explicit owner rollout approval.
- Client requests cannot select another user's `accountId` or transfer pending sync intents across accounts or devices.
- Private `storage_key` and raw source fields are never exposed in player responses or logs.

## SDK & AI Guide Alignment
- `packages/cartridge/src/save-authoring.ts` documents supported `saveCapabilities` declarations and manual `serialize(ctx)` / `init(ctx)` hooks only for reviewed manifest workflows, without advertising unimplemented adapters.

## Rollback Notes
- Disabling `managedCloudEnabled` (or removing cloud storage credentials) cleanly disables remote sync routes (`404`) while preserving all local IndexedDB saves, legacy v1/v2 records, and offline gameplay with zero data loss.
