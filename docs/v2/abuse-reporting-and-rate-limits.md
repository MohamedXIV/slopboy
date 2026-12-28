# Abuse Reporting, Moderation Appeals & Rate-Limit Policy (#39)

## Overview
Slopboy enforces layered abuse prevention across player reports, ratings, play-event telemetry, private shares, staged uploads, and MCP draft writes, routing community safety reports into the audited `/admin` console.

## Rate & Payload Quota Policy (`apps/web/server/rate-limit-policy.ts`)
| Surface | Quota / Window | Payload Cap | Enforcement |
| --- | --- | --- | --- |
| `game.reports` | 10 / 24h per verified user (+ 1 open report per game) | 4 KiB | DB quota (`CREATE_GAME_REPORT_SQL` -> HTTP `429` / `409`) + `readBoundedJson` |
| `game.ratings` | 30 / hour per user (1 active rating per game) | 512 B | Unique `(game_id, user_id)` upsert + `readBoundedJson` |
| `game.play_events` | 120 / hour per actor (max 1h duration/ping) | 512 B | `parsePlayEventInput` + `readBoundedJson` |
| `game.shares` | 50 active shares per game | 2 KiB | DB quota (`GRANT_GAME_ACCESS_SQL` -> HTTP `429`) |
| `game.staged_uploads` | 20 / hour per user | 2 MiB | Signed game-bound upload tickets + byte cap |
| `mcp.draft_writes` | 30 / hour per user | 256 KiB | Delegated write cap + secret scanner |

## Admin Log Privacy & Moderation Appeals
- `sanitizeModerationAuditNote` and `redactPrivateLogFields` strip control characters, email addresses, bearer/JWT tokens, signed URL query parameters (`sig=`, `token=`, `ticket=`), and forbidden keys (`storage_key`, `source_text`, `cookie`, `authorization`) so admin audit logs never leak private user data.
- `parseModerationAppealInput` validates creator appeal reasons (`10–1000` characters) and optional immutable `revisionId` UUIDs while rejecting unknown fields.
- Every report submission and resolution records an `audit_events` row atomically in PostgreSQL and enforces `sameOriginMutation` and `Cache-Control: private, no-store`.

## Rollback Notes
- No database migrations or breaking API changes were introduced.
- Reverting this PR removes the policy/helper module cleanly without altering any recorded `game_reports` or `audit_events` rows.
