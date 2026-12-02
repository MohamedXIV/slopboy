# Slopboy — Agent-Native Platform Roadmap

**Updated:** 2026-12-02 · **Status:** Canonical routes, game ownership, private source drafts/history/comparison, Save Manager (#36 code complete on main), unified HeroUI v3 Design Language, `/devices` locker, and interactive WebGL2 3D `Slopboy 1000` view are on `main`. Next P0 gates: OAuth/Remote MCP (#28 / PR #101), isolated safe game builds/sandboxing (#32/#33/#4/#45), and hosted production account/cloud acceptance (#96/#90/#36).

**GitHub Project:** [Slopboy — Agent-Native Platform Roadmap](https://github.com/users/MohamedXIV/projects/7)  
**Long-term product register:** [Long-Term Vision](docs/product/long-term-vision.md) · [Agents' entrypoint](AGENTS.md) · [Design Language](docs/design/design-language.md)  
**Architecture:** [ADR-002](docs/architecture/adr-002-production-cutover.md) (UUIDs/Legacy) · [ADR-003](docs/architecture/adr-003-agent-native-platform.md) (ChatGPT/Claude MCP, SaaS roles, hosting) · [ADR-004](docs/architecture/adr-004-approved-game-frameworks.md) (approved frameworks/cartridge runtime)

**AI game-idea entry point:** [#102](https://github.com/MohamedXIV/slopboy/issues/102) adds a public `/ai` prompt/guide experience with versioned Markdown/JSON and **optional Genre**. This discoverability track complements #46/#49; it does not bypass OAuth, account-owned drafts, adapter approval, sandboxing or public-review gates. Merged in [PR #106](https://github.com/MohamedXIV/slopboy/pull/106).

**Save UX refinement (#36):** owner-approved flat Autosaves / Manual saves; local rolling five and exact historical autosave backup, player UI/search/sort/manual management, opt-in automatic cloud sync with bounded retention and reconciliation, and HeroUI v3 Save Manager redesign are merged on `main` (PRs #127–#149). Existing admin-only cloud QA and hosted multi-account acceptance remain tracked separately. See [ADR-006](docs/architecture/adr-006-game-save-management.md).

## Locked product direction

- **Framework-based AI games:** new cartridges contain game source written against an **approved, version-pinned engine template** (first KAPLAY candidate, Phaser 4 planned, PixiJS 8 later evaluation); not arbitrary self-contained HTML/CSS/JS websites. An engine-neutral host contract handles input, saves, lifecycle and display. Frameworks do not make uploaded JavaScript trusted. See [ADR-004](docs/architecture/adr-004-approved-game-frameworks.md) and [Epic #43](https://github.com/MohamedXIV/slopboy/issues/43).
- **AI-assisted creation is the core product**, not a future optional feature. A creator connects their own Slopboy account to ChatGPT or Claude using an authenticated Remote MCP connector and creates a game inside those clients. Slopboy receives the game source and assets; no paid generation API subscription is required from Slopboy.
- A new game is a **private, account-owned draft by default**. Friends see it only through explicit grants. Only reviewed approved immutable revisions become publicly discoverable.
- A Slopboy user may be guest/player/creator in one identity; the protected `/dashboard` manages My Games, revisions, permissions, stats, integrations and saves. `/admin` manages moderation, approval and platform operations. A web game-code Studio is not in launch scope.
- **Canonical URLs:** `/` home, `/devices` multi-generation handheld locker, `/library` full catalog and personal collection, `/play/[gameId]` UUID route, `/games/[gameId]` detail, `/dashboard` user/creator, `/admin` operator, and `/legacy` for old prototype. UUID game/revision IDs are immutable; titles are mutable display data.
- **Display-only virtual hardware:** logical resolution, aspect ratio and indexed-color count (e.g. `160×144 / 4 shades` for Gen 01 `Slopboy 1000`); no invented CPU/RAM/ROM, save-size, audio or FPS hardware caps. Storage/upload abuse quotas are independent platform policies.
- **Hosting:** **Vercel** hosts Next.js for now; **Neon** provides data/Auth/Object Storage and candidate Remote MCP Functions. **Render is only a future alternative to Vercel for hosting the Next.js frontend/app**, not a replacement for Neon. Keep portable Next.js runtime/config and document OAuth redirect, domain, cookie and PWA changes before any switch.
- **Safety:** guest IndexedDB saves remain offline-first; untrusted games never run in privileged app or MCP contexts. Existing [#4](https://github.com/MohamedXIV/slopboy/issues/4) is the untrusted-code sandbox gate; the KAPLAY experiment alone doesn't satisfy it.

## Milestones and epics

| Milestone | Epic and implementation issues | Exit criterion |
|---|---|---|
| **M0 · Canonical app** | [#15](https://github.com/MohamedXIV/slopboy/issues/15): [#23 UUID/save aliases](https://github.com/MohamedXIV/slopboy/issues/23) → [#22 routes/legacy](https://github.com/MohamedXIV/slopboy/issues/22) → [#24 Next.js dynamic/PWA](https://github.com/MohamedXIV/slopboy/issues/24) | No `/v2` for users; canonical UUID play pages; old saves/bookmarks preserved; real dynamic Next deploy passes |
| **M1 · User/data** | [#16](https://github.com/MohamedXIV/slopboy/issues/16): [#25 Neon dev/schema](https://github.com/MohamedXIV/slopboy/issues/25), [#26 Auth/roles](https://github.com/MohamedXIV/slopboy/issues/26), [#27 DB catalog/ownership](https://github.com/MohamedXIV/slopboy/issues/27) | Two real accounts; private user drafts and public catalog with UUIDs; guest play intact |
| **M2 · Agent-native private game (core product)** | [#17](https://github.com/MohamedXIV/slopboy/issues/17): [#28 OAuth](https://github.com/MohamedXIV/slopboy/issues/28), [#29 MCP tools](https://github.com/MohamedXIV/slopboy/issues/29), [#30 ChatGPT+Claude E2E](https://github.com/MohamedXIV/slopboy/issues/30). [#18](https://github.com/MohamedXIV/slopboy/issues/18): [#31 uploads](https://github.com/MohamedXIV/slopboy/issues/31), [#32 builds](https://github.com/MohamedXIV/slopboy/issues/32), [#33 sandbox](https://github.com/MohamedXIV/slopboy/issues/33) + existing [#4](https://github.com/MohamedXIV/slopboy/issues/4) | Game genuinely created in ChatGPT and Claude, private in owner dashboard, safely built and playable to authorized owner only |
| **M2a · Approved game frameworks** | [#43](https://github.com/MohamedXIV/slopboy/issues/43): [#44 host manifest/SDK](https://github.com/MohamedXIV/slopboy/issues/44), [#45 KAPLAY adapter](https://github.com/MohamedXIV/slopboy/issues/45), [#46 AI engine templates](https://github.com/MohamedXIV/slopboy/issues/46) (P0); [#47 Phaser 4](https://github.com/MohamedXIV/slopboy/issues/47) (P1); [#48 PixiJS 8](https://github.com/MohamedXIV/slopboy/issues/48) (P2) | First AI-created private game uses a version-pinned tested engine/adapter; untrusted JS sandbox and approval remain required |
| **M2b · Manual creator fallback** | [#49](https://github.com/MohamedXIV/slopboy/issues/49): signed-in Paste Code → private draft; [#104](https://github.com/MohamedXIV/slopboy/issues/104): AI clipboard handoff + immutable, comparable private source history, dependent on #49/#31; same #31/#32 secure pipeline as MCP | Players can manually submit source from any AI, save newer drafts without overwriting old source, compare two versions, and restore an old version *as a new draft revision*; game only becomes playable after a validated safe preview |
| **M3 · Player/creator experience** | [#19](https://github.com/MohamedXIV/slopboy/issues/19): [#34 My Games](https://github.com/MohamedXIV/slopboy/issues/34), [#35 friend sharing](https://github.com/MohamedXIV/slopboy/issues/35), [#36 game save management & cloud sync](https://github.com/MohamedXIV/slopboy/issues/36), [#37 analytics/ratings](https://github.com/MohamedXIV/slopboy/issues/37) | Owner manages games, stats, private grants and opt-in quota-protected synced saves |
| **M4 · Admin moderation** | [#20](https://github.com/MohamedXIV/slopboy/issues/20): [#38 review](https://github.com/MohamedXIV/slopboy/issues/38), [#39 reports](https://github.com/MohamedXIV/slopboy/issues/39) | Server-only admin roles, audited approvals; unapproved content stays non-public |
| **M5 · Reliability/launch** | [#21](https://github.com/MohamedXIV/slopboy/issues/21): [#40 offline](https://github.com/MohamedXIV/slopboy/issues/40), [#41 hosting portability](https://github.com/MohamedXIV/slopboy/issues/41), [#42 release QA](https://github.com/MohamedXIV/slopboy/issues/42) | Dynamic PWA, mobile/WebKit, security/permissions/quotas, Vercel↔Render Next.js guide and rollback evidence |

M0/M1/M2 are partially parallelizable: the OAuth contract and remote MCP tool schemas can start while canonical routes are being migrated, but *success* depends on real data ownership and a safe game bundle.

## Long-term Product Vision (deliberately deferred)

The MVP roadmap above is **not** the full planned platform. The persistent future-feature register lives in [Long-Term Product Vision](docs/product/long-term-vision.md), with six GitHub parent Epics and 12 execution issues. Agents must read it for architecture compatibility but **must not implement deferred features as scaffolding in current Sprints**.

| Long-term track | Epic | Detailed Issues | When to revisit |
| --- | --- | --- | --- |
| Slop Coins, achievements, unlockables | [#50](https://github.com/MohamedXIV/slopboy/issues/50) | [#56](https://github.com/MohamedXIV/slopboy/issues/56), [#57](https://github.com/MohamedXIV/slopboy/issues/57) | P2: verified identity/events, after beta |
| Multi-file games, assets, cartridge art | [#51](https://github.com/MohamedXIV/slopboy/issues/51) | [#58](https://github.com/MohamedXIV/slopboy/issues/58), [#59](https://github.com/MohamedXIV/slopboy/issues/59) | P1: after secure one-file drafts |
| P2P / local multiplayer | [#52](https://github.com/MohamedXIV/slopboy/issues/52) | [#60](https://github.com/MohamedXIV/slopboy/issues/60), [#61](https://github.com/MohamedXIV/slopboy/issues/61) | P2: optional measured pilot |
| Discoverability, creator profiles, collections | [#53](https://github.com/MohamedXIV/slopboy/issues/53) | [#62](https://github.com/MohamedXIV/slopboy/issues/62), [#63](https://github.com/MohamedXIV/slopboy/issues/63) | P1: published catalog and moderation |
| IP/rights, privacy, backups, cost governance | [#54](https://github.com/MohamedXIV/slopboy/issues/54) | [#64](https://github.com/MohamedXIV/slopboy/issues/64), [#65](https://github.com/MohamedXIV/slopboy/issues/65) | P1: minimums before public UGC |
| Physical shutdown/boot, personalization, future 3D | [#55](https://github.com/MohamedXIV/slopboy/issues/55) | [#66](https://github.com/MohamedXIV/slopboy/issues/66), [#67](https://github.com/MohamedXIV/slopboy/issues/67) | P1 lifecycle, P2 cosmetics/3D |

The canonical-route sequence #23 → #22 → #24 and the #44 engine contract are complete. The long-term tracks remain deferred (with an optional zero-dependency 3D `Slopboy 1000` inspection/play mode already shipped on `/play/[gameId]`).

## Experimental deployment policy (owner-approved)
Production-first until public launch: retain PRs, exact-head CI and disposable local database tests; use the canonical production deployment for hosted acceptance. Do not provision or troubleshoot separate hosted Preview environments by default. Keep experimental features disabled until their service and authorization checks pass. Keep existing dev resources, preserve data and rollback paths, and revisit environment separation before opening the platform to users.

## Active Sprint 2 — Integration and account-backed platform

- **Merged baseline:** Integration #77 and PRs #78, #91 and #97 are complete on main. Keep #26/#27/#34/#90 acceptance tracked separately. A prior production checkpoint verified a signed-in player creating and reloading a private draft and receiving an admin denial. A second authenticated account, real admin actions, and hosted publication and revocation still need verification. See [#90](https://github.com/MohamedXIV/slopboy/issues/90) for that evidence and its limits.
- **Manual source ingestion:** #98 added private validation and persistence, #106 added AI handoff and immutable revision history, and #107 added private staged uploads. #110 makes new projects source-only and preserves owner access to previously uploaded files. Track hosted and live migration evidence separately from repository merges.
- **My Games and source history:** [#113](https://github.com/MohamedXIV/slopboy/pull/113) shows the latest saved draft and its validation state. [#114](https://github.com/MohamedXIV/slopboy/pull/114) compares immutable source versions. Hosted dev checks with two accounts verified listing isolation, edit and restore, refreshed draft status, comparison, and denied foreign source reads. Hosted dev verification for [#34](https://github.com/MohamedXIV/slopboy/issues/34) also covered owner metadata saves and reload, and denied foreign metadata reads and edits. Live integration status and real build failures depend on the OAuth and build tracks.
- **Save management (#36):** PRs #127–#149 merged the save capability contract, rolling autosaves, permanent checkpoints, managed cloud sync/restore with transactional deletion/replacement, and the HeroUI v3 in-player Save Manager. Hosted multi-account cloud acceptance remains tracked separately.
- **Design Language, Devices & 3D Handheld:** PRs #150–#162 established `docs/design/design-language.md`, unified all modern routes on HeroUI v3 (including `/devices`, `/library`, `/ai`, `/dashboard`, `/import`, `/manage/*`, `/admin`, `/play/[gameId]`, and custom 404/error screens), and shipped an interactive zero-dependency WebGL2 3D `Slopboy 1000` view with live shell theme syncing and direct 3D button tap/touch controls.
- **MCP contracts and OAuth:** [PR #100](https://github.com/MohamedXIV/slopboy/pull/100) covers versioned tool inputs and errors. Keep deployed writes disabled until OAuth identity and ownership-aware persistence are verified. [Draft PR #101](https://github.com/MohamedXIV/slopboy/pull/101) has a read-only dev OAuth Preview and needs rebasing onto `main`. Real ChatGPT and Claude consent, identity, refresh and disconnect remain acceptance gates under #28/#30.
- **Playable private cartridges:** #108 supplies deterministic build inputs, and #109 adds fixture-only build jobs. #111 demonstrates a repository-owned game with procedural graphics, audio and offline saves. #112 verified owner-only access to that fixed demo on dev. Player draft source stays non-executable. Player builds and preview stay gated on #32/#45/#33/#4. Public release requires separate moderation under #38.

Follow the single-writer rule in [AGENTS.md](AGENTS.md) and check current issue and PR claims before starting. Repository checks on a commit and live account acceptance are separate evidence.

## Sprint 1 — historical starting plan (completed on review branches)

**Primary order:** [#23](https://github.com/MohamedXIV/slopboy/issues/23) **UUID contract and non-destructive legacy save mapping** → [#22](https://github.com/MohamedXIV/slopboy/issues/22) **promote the Slopboy UI and keep the old prototype as `/legacy`** → [#24](https://github.com/MohamedXIV/slopboy/issues/24) **dynamic Next.js deploy without breaking PWA/guest games**.

**Engine work runs in parallel:** [#44](https://github.com/MohamedXIV/slopboy/issues/44) should design the engine-neutral manifest/host API alongside #23 without blocking the canonical route cutover. [#45](https://github.com/MohamedXIV/slopboy/issues/45) + [#46](https://github.com/MohamedXIV/slopboy/issues/46) are gates for the first end-to-end AI-created KAPLAY game (#30). Phaser #47 and PixiJS #48 are **not launch blockers** for that first vertical slice.

**Manual creator path:** [#49](https://github.com/MohamedXIV/slopboy/issues/49) supports saving private source drafts. Preview still depends on #4/#32/#33 and the engine adapter gate.

**Backend and connector follow-up:** #25 is complete. #26 tracks live account isolation and #28 tracks OAuth compatibility for the MCP write path.

**Sprint exit:** UUID routes, guest saves preserved, root new UI + legacy route, running dynamic Vercel Preview and real Chromium/mobile controls. No fake cloud or OAuth connected indicators.

## Manual paste-to-private-draft — earlier fallback slice

**Procedural authoring.** New creator builds use source modules only. Code generates the art and audio. The device defines display and controls; real service quotas and worker isolation do not emulate hardware limits.

**Manual AI handoff (#102/#104).** The merged flow combines `/ai`, manual `/import` and owner-scoped, paginated Source history. Branch-scoped dev Previews with migration 005 verified real sign-in, source saves, immutable restore and cross-account denial. Build, execution and sharing approval remain open.

**[Issue #49](https://github.com/MohamedXIV/slopboy/issues/49) — P0.** The creator signs into Slopboy, copies `.ts`/`.js` code generated by ChatGPT/Claude/other AI, selects an approved engine/template and pastes it through `/dashboard → My Games → New game`. The same server-side service as future MCP ingestion verifies session ownership, limits inputs and saves an unexecuted **private draft** with diagnostics. Private-only access is **not** a security sandbox. Preview waits for validated isolated builds (#31, #32, #33, #4). Public publication always requires human review.

This path can validate real data persistence and ownership **before official AI plugin approval**, without postponing the ChatGPT/Claude Remote MCP goal. No custom HTML/CSS/JS website uploads: approved pinned game framework templates still apply. See [ADR-005](docs/architecture/adr-005-manual-source-ingestion.md).

## First real game acceptance journey

1. Creator signs in, linking their Slopboy account to **both ChatGPT and Claude** through OAuth.
2. ChatGPT or Claude calls `create_game_draft` with an authenticated tool, creating an immutable UUID-owned private draft. User identity always comes from verified server auth, **never** model-supplied account IDs.
3. Assistant transfers source/assets through bounded, verified uploads; isolated build and preview return honest state.
4. Owner sees game immediately in My Games and can play only when the safe preview passes. A second unrelated account cannot access it.
5. Optional private friend sharing uses grants; public discoverability requires admin review.
6. The same process is repeated against the other AI client to prove interoperability.

## Existing work and release constraints

- [PR #14](https://github.com/MohamedXIV/slopboy/pull/14) is merged. The canonical UI serves the new routes and the original prototype lives under `/legacy`. Published-game eligibility and guest saves remain separate.
- Existing issues [#2](https://github.com/MohamedXIV/slopboy/issues/2), [#3](https://github.com/MohamedXIV/slopboy/issues/3) and legacy PRs are completed history. [#4](https://github.com/MohamedXIV/slopboy/issues/4) remains a security blocker. Legacy [#5](https://github.com/MohamedXIV/slopboy/issues/5) and [#6](https://github.com/MohamedXIV/slopboy/issues/6) need separate reconciliation rather than duplicate tickets.
- Every issue closes with tested code, typecheck/lint/build and relevant browser/security evidence, migration and rollback notes, and a small PR. Avoid unnecessary ongoing CI minutes and unapproved paid infrastructure.
- Use the linked GitHub issues and pull requests to verify current work status.

No calendar dates or production-ready status are implied by this roadmap.

### #36 — Revised save management scope

Follow [ADR-006](docs/architecture/adr-006-game-save-management.md): capability contract → atomic local slots → in-game manager and live capture → compatibility → cloud restore/conflicts → creator SDK/guide. Preserve existing saves, admin-only cloud QA, and all original quota/ownership acceptance. Do not claim manual capture for a game without a supported serialization hook.
