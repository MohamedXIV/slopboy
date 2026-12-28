# Private Friend Access Grants & Library Entitlement (#35)

## Overview
Creators can invite specific verified Slopboy accounts (`friend` or `tester`) to access a private game via `/manage/[gameId]` (`GameSharingAndStatsPanel`) and `/api/manage/games/[gameId]/shares`. Invited players see only explicitly shared games in `/api/account/shared-games` and on `/dashboard`.

## Security & Entitlement Guarantees
- **Explicit, non-enumerable grants**: Access requires an explicit row in `public.game_access`. No automatic friend visibility exists from account relationships, and strangers cannot enumerate private games or files.
- **Expiry & immediate revocation**:
  - `LIST_SHARED_WITH_ME_SQL` and `READ_SHARED_VISIBLE_GAME_SQL` strictly enforce `ga.expires_at IS NULL OR ga.expires_at > clock_timestamp()`.
  - Revoking a grant (`DELETE /api/manage/games/[gameId]/shares`) removes the entitlement immediately and records an `audit_events` entry atomically.
  - The creator UI requires two-step confirmation before revoking an active grant and masks recipient email addresses (`maskedEmail`).
- **Zero private source leakage**: All sharing queries and routes omit `storage_key` and `source_text`, enforce `currentSubject()` + `emailVerified`, and set `Cache-Control: private, no-store`.

## Privacy & Abuse Constraints
- Grant creation enforces per-game share quotas (`SHARE_LIMIT_REACHED` HTTP 429) and rejects self-sharing or unverified accounts without exposing user directory listings.
- Mutations (`POST` / `DELETE`) enforce `sameOriginMutation` and bounded JSON payload parsing (`readBoundedJson`).

## Rollback Notes
- No database migrations or breaking API changes were introduced.
- Reverting the PR restores the prior `/manage/[gameId]` UI cleanly with zero impact on existing `public.game_access` rows.
