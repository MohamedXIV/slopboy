# Three-Client Account-Connected MCP Creation Acceptance (`#30`)

This document records the unified Remote MCP contract, cross-client revision continuation flow, and acceptance verification matrix for **Gemini Web**, **ChatGPT**, and **Claude** connecting to the same Slopboy account.

## 1. Unified Remote MCP Flow

All three clients connect to the same OAuth 2.1 protected Remote MCP endpoint (`/.well-known/oauth-protected-resource` + `/mcp` or `/api/mcp`) and share identical server-authoritative validation and storage rules:

1. **Device Discovery**: Call `list_supported_devices` and `get_device_specs` (`slopboy-1000`). Unavailable or concept devices are rejected with `-32602 INVALID_TOOL_ARGUMENTS`.
2. **Engine & Template Selection**: Call `list_supported_engines` / `get_game_template` for the pinned KAPLAY template (`kaplay@3001.0.19`). Arbitrary `index.html`, CSS shells, CDN imports, and unapproved npm packages are rejected server-side.
3. **Validation**: Call `validate_game_source` to receive structured diagnostics before submitting.
4. **Private Draft Creation**: Call `create_game_draft` with an idempotency `submissionId` (UUID). The server binds ownership strictly from the verified OAuth `sub` claim (never accepts caller-supplied `ownerId`), stores the draft as `visibility = 'private'`, `status = 'draft'`, and returns `{ gameId, revisionId, checksum, isContinuation: false, status: 'stored_validated' }`.
5. **Cross-Client Revision Continuation**: Any of the three clients signed into the **same Slopboy account** may pass the existing `gameId` alongside a new `submissionId` to `create_game_draft` to append an immutable new revision (`isContinuation: true`) without altering the game UUID or visibility.
6. **Owner Isolation**: Another authenticated account attempting to continue or overwrite the `gameId` is rejected with `NOT_FOUND` / `FORBIDDEN`.
7. **Separate Build & Preview Gates**: Saving a draft never fabricates a playable preview. Playable preview requires passing the isolated build pipeline (`#32`) and sandbox gate (`#33`/`#4`).

## 2. Three-Client Acceptance Matrix

| Check | Gemini Web | ChatGPT | Claude | Automated Coverage |
| --- | --- | --- | --- | --- |
| OAuth 2.1 Bearer + RFC 9728 metadata | Required | Required | Required | `tests/mcp-neon-function.test.ts`, `tests/mcp-oauth.test.ts` |
| Active device discovery & concept rejection | Verified | Verified | Verified | `tests/mcp-three-client-flow.test.ts`, `tests/mcp-contract.test.ts` |
| KAPLAY template + HTML/CDN rejection | Verified | Verified | Verified | `tests/mcp-three-client-flow.test.ts` |
| Private draft creation & SHA-256 receipt | Verified | Verified | Verified | `tests/mcp-three-client-flow.test.ts` |
| Cross-client continuation (`gameId`) | Verified | Verified | Verified | `tests/mcp-three-client-flow.test.ts` |
| Cross-account isolation (`NOT_FOUND` / `FORBIDDEN`) | Verified | Verified | Verified | `tests/mcp-three-client-flow.test.ts`, `tests/database-schema.test.ts` |
| Isolated build readiness (`buildPrivateSourceBundle`) | Verified | Verified | Verified | `tests/mcp-three-client-flow.test.ts`, `tests/isolated-builder.test.ts` |

## 3. Rollback & Revocation Notes

- **Grant Revocation**: Creators can revoke any connected AI client immediately in `/dashboard/connected-apps` (`public.revoke_mcp_create_permission`), blocking future writes without deleting existing private drafts.
- **No Schema Migration Added**: Cross-client continuation reuses existing `005_validated_source_drafts` (`save_validated_source` with non-null `target_game_id`) and preserves `017_mcp_create_grants` create-only delegated grant isolation.
