# Player/Creator Statistics, Ratings & Spoiler-Safe Progress Contract (#37)

## Overview
`/games/[gameId]` (`GameCommunityPanel`) and `/api/games/[gameId]/ratings`, `/api/games/[gameId]/play-event`, and `/api/manage/games/[gameId]/stats` provide genuine play activity metrics, one editable star rating per verified player account, and a strict spoiler-safe milestone contract (`apps/web/lib/game-stats-contract.ts`).

## Honesty & Anti-Abuse Guarantees
- **Genuine play counts & session duration**: `parsePlayEventInput` bounds session durations (`MAX_PLAY_EVENT_DURATION_MS`) and rejects negative or non-integer durations. No fabricated play counts or synthetic averages are shown.
- **One rating per user per game**: `UPSERT_GAME_RATING_SQL` enforces integer `1..5` ratings, blocks owners from rating their own games (`g.owner_id <> u.id`), and allows players to update or clear their rating cleanly.
- **Spoiler-safe progress & anti-minting boundary**:
  - `summarizeMilestones` returns `progressPercent: null` for arcade/shooter/endless genres and for games without creator-authored milestones—never fabricating a main-story completion percentage.
  - `validateSpoilerSafeMilestones` rejects any payload containing untrusted minting fields (`coins`, `currency`, `reward`, `rewards`, `xp`, `trusted`, `verifiedAchievement`, `badgeGrant`), ensuring untrusted game JS can never mint trusted currency or achievements.
- **Moderation hooks ready for #39**: Player reports submit to `/api/games/[gameId]/reports` with daily quota enforcement (`MAX_DAILY_REPORTS_PER_USER`) and route directly to the audited `/admin` reports queue.

## Privacy & Rollback Notes
- All stats and rating endpoints return `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`.
- No database migrations were added; reverting the PR restores the prior `/games/[gameId]` UI cleanly with zero data loss.
