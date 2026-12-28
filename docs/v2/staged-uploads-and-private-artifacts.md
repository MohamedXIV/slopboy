# Safe Staged Game Uploads & Private Artifacts (`#31`)

This document describes the security boundary, integrity guarantees, and migration/rollback procedure for private staged game uploads in Slopboy.

## 1. Architecture & Security Controls

Both manual dashboard ingestion and authenticated creator uploads share the same engine allowlist, validation rules, private storage boundary, and quota accounting:

- **Atomic Ownership & Quota Reservation (`public.staged_game_artifact`)**:
  - Uses a per-actor PostgreSQL transactional advisory lock (`pg_advisory_xact_lock`) inside a `SECURITY DEFINER` function (`packages/database/migrations/006_staged_game_artifacts.up.sql`).
  - The application database role receives `EXECUTE` on `public.staged_game_artifact` only — no direct `SELECT`/`INSERT`/`UPDATE`/`DELETE` grants on `staged_game_projects` or `staged_game_files`.
  - Verifies the caller owns the target game (`games.owner_id = actor`) and that the game is still `visibility = 'private'` and `status = 'draft'`.
  - Reclaims expired, unfinalized staging reservations (`expires_at <= clock_timestamp()`) automatically before enforcing per-actor byte quotas (`STAGED_ARTIFACT_QUOTA_BYTES`, max 64 MiB) and stage count limits (max 64 projects).
  - Enforces idempotency via `UNIQUE (actor_id, request_key)`: replaying the exact key and manifest returns the existing stage without double-charging quota; mismatched game or manifest returns `409 CONFLICT`.

- **Path, Type, SSRF & Size Validation (`apps/web/server/staged-artifact-policy.ts`)**:
  - Canonical paths only: `src/[a-z0-9][a-z0-9_-]{0,47}.(ts|js)` and `assets/[a-z0-9][a-z0-9_-]{0,47}.(png|jpg|wav)`. Rejects path traversal (`..`, `%2e`), URL/SSRF schemes (`http://`, `https://`, `file://`, `data:`), arbitrary HTML/SVG/CSS shells, and duplicate paths.
  - Per-file ceilings: 64 KiB for source modules, 512 KiB for assets, 2 MiB total per staged project, 1–16 files.
  - Rejects `Content-Encoding` headers on upload (`415 UNSUPPORTED_MEDIA`) and reads streams with a hard byte ceiling (`readBoundedBytes`, `413 INVALID_SIZE`) to prevent compressed/chunked expansion bombs.
  - Verifies exact SHA-256 checksums, AST-level source import allowlists (`inspectPrivateSource`), PNG signature + `IHDR` dimensions (`<= 2048x2048`, `<= 16 MiB` uncompressed RGBA) + `IEND` trailer, JPEG SOI/EOI markers, and WAV `RIFF`/`WAVE`/`fmt ` headers.

- **Signed Short-Lived Access & Immutable Finalization (`apps/web/server/staged-artifact-handler.ts`)**:
  - Every `PUT` upload and `GET` private artifact download requires an HMAC-SHA256 ticket (`X-Slopboy-Artifact-Ticket`) bound to `(action, actorId, gameId, stageId, path, expiresAt)` and verified in constant time (`timingSafeEqual`).
  - Tickets expire within 5 minutes (capped by stage expiry while unfinalized). Cross-user, cross-game, wrong-action, and expired tickets are rejected with `403 INVALID_TICKET`.
  - Finalizing a stage verifies all declared files are stored with matching SHA-256 digests, locks the stage (`finalized_at`), records a `game.project_finalized` audit event, prevents further writes (`409 FINALIZED` + `BEFORE UPDATE` immutability trigger on `staged_game_files`), and computes a deterministic, locale-independent `uploadDigest` (`computeStagedUploadDigest`).
  - Private artifact downloads always serve `Content-Type: application/octet-stream`, `Content-Disposition: attachment`, `Content-Security-Policy: default-src 'none'; sandbox`, `Cache-Control: private, no-store`, and `X-Content-Type-Options: nosniff`.

## 2. Migration & Rollback Notes (`006_staged_game_artifacts`)

- **Forward Migration**: `packages/database/migrations/006_staged_game_artifacts.up.sql`
  - Creates `public.staged_game_projects`, `public.staged_game_files`, the `staged_file_immutable` trigger, and `public.staged_game_artifact(...)` with `REVOKE ALL ... FROM PUBLIC`.
  - Required runtime environment variables when enabling the endpoint:
    - `STAGED_ARTIFACTS_ENABLED=1`
    - `STAGED_ARTIFACT_TICKET_SECRET` (>= 32 bytes high-entropy secret)
    - `STAGED_ARTIFACT_QUOTA_BYTES` (optional, defaults to `16777216` / 16 MiB, max 64 MiB)
  - Database grant required for the scoped web role:
    ```sql
    GRANT EXECUTE ON FUNCTION public.staged_game_artifact(uuid, uuid, uuid, text, jsonb, bytea) TO <web_role>;
    ```

- **Rollback**: `packages/database/migrations/006_staged_game_artifacts.down.sql`
  - **Pre-rollback warning**: Export any retained private staged projects before running `down`, as rolling back `006` drops `staged_game_files`, `staged_game_projects`, and `public.staged_game_artifact(...)`.
  - Migration `005_validated_source_drafts` (single-file manual paste drafts) and earlier curated catalog tables are completely unaffected by rolling back `006`.
  - Disable `STAGED_ARTIFACTS_ENABLED` (unset or `0`) before rolling back the schema so the API fails closed with `503 UNAVAILABLE`.

## 3. Automated Verification

- Policy, digest determinism, ticket binding, media magic-byte checks, and full HTTP route security contract: `tests/staged-artifacts.test.ts`
- Real PostgreSQL `SECURITY DEFINER` concurrency, idempotency, quota reservation, expiry reclamation, cross-user isolation, immutability trigger, and `006` up/down migration checks: `tests/database-schema.test.ts`
