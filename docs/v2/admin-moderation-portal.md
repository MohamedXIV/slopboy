# Operator-Only Admin Portal & Audited Moderation Queue (#38)

## Overview
`/admin` (`PlatformGames`, `AdminReviewQueue`, `AdminReportsQueue`) provides the operator-only moderation console for reviewing creator submissions, triaging player reports, and managing first-party Slopboy platform cartridges.

## Security & Authorization Invariants
- **Server-side non-admin rejection**: Every `/api/admin/*` route (`/api/admin/overview`, `/api/admin/reviews`, `/api/admin/reviews/[gameId]`, `/api/admin/reports`, `/api/admin/reports/[reportId]`) and `/api/manage/games` independently verifies `currentSubject()`, `emailVerified`, and `canManagePlatformGames(profile)`—returning `401` or `403` regardless of UI state.
- **SQL-level role enforcement**: `LIST_ADMIN_REVIEW_QUEUE_SQL`, `ADMIN_APPROVE_GAME_SQL`, `ADMIN_NON_APPROVE_GAME_SQL`, `LIST_ADMIN_REPORTS_SQL`, and `RESOLVE_ADMIN_REPORT_SQL` all enforce `public.users.role = 'admin' AND id <> PLATFORM_OWNER_ID` directly in PostgreSQL.
- **Immutable revision publication**: Approving a game (`ADMIN_APPROVE_GAME_SQL`) requires an explicit `revisionId` belonging to that game, sets that immutable revision to `published`, updates `games.current_published_revision_id`, and logs both `public.moderation_reviews` and `public.audit_events` atomically.
- **Safe rejection & revocation**:
  - Rejecting returns the game to `status = 'draft'` and `visibility = 'private'` with a mandatory audited reason (`>= 5` characters).
  - Unpublishing / revoking sets `visibility = 'private'`, `status = 'archived'`, and clears `current_published_revision_id = NULL`, immediately removing public discovery access.
  - Both UI queues require a two-step confirmation before executing destructive unpublish actions.

## Privacy & Abuse Constraints
- Admin endpoints never return creator source text or private storage keys (`tests/community-moderation.test.ts` asserts SQL queries omit `storage_key` and `source_text`).
- Mutation routes enforce `sameOriginMutation` and bounded JSON payload parsing (`readBoundedJson`).
- All admin responses carry `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`.

## Rollback Notes
- This slice adds no database migrations and preserves all existing `/api/admin/*` contracts.
- Reverting the PR restores the prior `/admin` UI cleanly without affecting any recorded `moderation_reviews` or `audit_events` rows.
