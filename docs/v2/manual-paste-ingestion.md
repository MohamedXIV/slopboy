# Manual Paste-to-Private-Game Draft Ingestion (`#49`)

This document summarizes the server-authoritative security contract, MCP parity guarantees, and migration/rollback notes for manual **Paste Code** submissions in `/dashboard`.

## 1. Shared Domain Pipeline (No Duplicated Security Path)

Manual dashboard submissions (`/api/manage/source` and `/api/manage/games/[gameId]/source`) and Remote MCP submissions (`create_game_draft`) execute the **exact same** validation, persistence, and build services:

1. **Server-Authoritative Validation (`packages/cartridge/src/private-source.ts`)**:
   - Pins the approved engine template (`kaplay@3001.0.19`) and device profile (`slopboy-1000`).
   - Enforces UTF-8 validity, 64 KiB byte cap, no null bytes, no HTML/XSS shells (`<...`), no triple-slash references, no dynamic `import()`, no `require`, allowlisted ES imports only (`kaplay`, `@slopboy/sdk`), and forbidden runtime global scanning (`window`, `document`, `fetch`, `eval`, `Function`, `WebSocket`, `localStorage`, etc.).
   - Rejects hardcoded secrets/credentials (OpenAI/GitHub/AWS tokens, PostgreSQL connection URLs, PEM private keys) before storage.
2. **Authenticated Ownership & Idempotent Persistence (`apps/web/server/private-source-save.ts`, `005_validated_source_drafts`)**:
   - Derives `actor.id` strictly from the verified Neon Auth session (`emailVerified: true`, non-system role); never trusts client-supplied `ownerId`.
   - Stores drafts strictly as `visibility = 'private'`, `status = 'draft'` with immutable SHA-256 checksums, idempotent `request_key`, and per-account quotas.
   - Never executes submitted code on upload or inside the dashboard text viewer.
3. **Separate Build & Preview Gates**:
   - Saving a private draft does **not** make it playable or public.
   - Isolated build (`packages/cartridge/src/isolated-builder.ts`, `#32`) and hostile-cartridge iframe sandbox (`#33`/`#4`) remain separate explicit gates, and public catalog listing requires manual moderation review.

## 2. Migration & Rollback Notes (`005_validated_source_drafts`)

- **Forward Migration**: `packages/database/migrations/005_validated_source_drafts.up.sql`
  - Adds `engine_manifest`, `source_digest`, `request_key`, `request_digest` to `public.game_source_drafts` and installs `public.save_validated_source(...)` as a transactional `SECURITY DEFINER` function.
- **Rollback**: `packages/database/migrations/005_validated_source_drafts.down.sql`
  - Drops `public.save_validated_source(...)` and removes the validated-draft columns while preserving earlier curated catalog tables and `004_source_drafts`.
  - Disable manual paste routes or drain in-flight requests before rolling back `005`.

## 3. Automated Verification

- Core parser/validator checks: `tests/private-source.test.ts`
- Shared persistence boundary & idempotency: `tests/private-source-save.test.ts`
- Secret detection, malicious/XSS input rejection, MCP/manual parity, cross-account isolation, and non-execution proof: `tests/manual-paste-acceptance.test.ts`
- Real PostgreSQL `005` migration, concurrency, quota, and rollback checks: `tests/database-schema.test.ts`
