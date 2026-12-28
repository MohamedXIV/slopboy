# My Games Dashboard & Connected Apps (#34)

## Overview
`/dashboard` (`AccountDashboard`) and `/dashboard/connected-apps` (`ConnectedApps`) provide the authenticated creator workspace for managing private drafts, published revisions, shared friend access, and delegated AI assistant permissions.

## Real Status & UX Guarantees
- **Owner-scoped reads only**: `/api/account/games`, `/api/account/shared-games`, and `/api/account/connected-apps` all authenticate from the verified Neon Auth session (`currentSubject()`). No foreign game IDs, source code, or storage keys are returned.
- **No fake connected/synced badges**: `/dashboard` queries `/api/account/connected-apps` directly. If delegation is disabled (`404`), the UI explicitly reports that delegated write permissions are not enabled in the current environment rather than showing simulated badges.
- **Build & validation visibility**: `apps/web/lib/dashboard-status.ts` derives status outcomes from real `sourceDraft.validated` and `latestRevision.status` values:
  - Unvalidated drafts display an inline danger callout and keep preview locked until validation passes.
  - Failed or rejected revisions surface in the **Needs attention** filter and summary counter.
  - Validated private drafts unlock the isolated sandbox preview route (`/manage/[gameId]/preview`).
- **Prompt refresh**: Creators can manually refresh `/dashboard` or `/dashboard/connected-apps` with `cache: 'no-store'` to pull newly saved MCP drafts or approval requests without a full page reload.

## Privacy & Abuse Constraints
- No database schema changes or widened SQL permissions were introduced.
- Public SSR HTML on `/dashboard` contains zero account-specific data; all private reads execute with `credentials: 'same-origin'` and `Cache-Control: private, no-store`.
- Delegated MCP permissions remain strictly scoped to creating private drafts (no editing existing games, publishing, or deletion).

## Rollback Notes
- This slice is purely UI + pure status helper (`apps/web/lib/dashboard-status.ts`) with no database migrations or API contract breaking changes.
- Reverting the PR restores the previous `/dashboard` and `/dashboard/connected-apps` views immediately with zero data impact.
