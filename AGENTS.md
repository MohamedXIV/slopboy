# Slopboy — Instructions for AI Coding Agents

**Read this before making architectural changes or generating new Slopboy game code.** This is the repository's lightweight onboarding index for Codex, Claude Code, Gemini, GitHub Copilot and future agents. The authoritative requirements are in linked documents and GitHub Issues; this file is *not* permission to implement future features unasked.

## Essential reading, in order
1. [ROADMAP.md](ROADMAP.md) — current active Sprint, milestone gates, issue dependencies. Issue #77's integration gate is complete and its PR is merged. Check current claims, PR base and blockers before accepting a task.
2. [docs/product/long-term-vision.md](docs/product/long-term-vision.md) — future progression/economy, multi-generation handheld evolution, `/devices` locker, rich assets, multiplayer, social discovery, governance, device power/UX. **Preserve extension seams, but do not implement deferred Epics.**
3. [ADR-002](docs/architecture/adr-002-production-cutover.md) — canonical paths, UUIDs, /legacy and guest-save migration.
4. [ADR-003](docs/architecture/adr-003-agent-native-platform.md) — OAuth-linked ChatGPT/Claude MCP, player/creator dashboard, admin, Neon backend, Vercel frontend.
5. [ADR-004](docs/architecture/adr-004-approved-game-frameworks.md) — pinned KAPLAY first candidate, Phaser 4 later, optional PixiJS, versioned game manifest/host lifecycle.
6. [ADR-005](docs/architecture/adr-005-manual-source-ingestion.md) — Paste Code private source-only draft, shared secure ingestion, no unvalidated execution.
7. [Design Language & Aesthetic Constitution](docs/design/design-language.md) — mandatory UI/UX rules (HeroUI v3, border-first shadow-free surfaces, lighter `400` display weights, semi-rounded vs. pill balance, open editorial vs. functional cards, unified `slopboy-components.css`, motion & muteable procedural SFX). Always inspect `/labs/design-system` before modifying UI.

## Product decisions not to accidentally regress
- The new Slopboy UI is canonical and V1 is under `/legacy`.
- **UI & Design System:** follow [docs/design/design-language.md](docs/design/design-language.md) and `/labs/design-system`. Use native HeroUI v3 components styled through `apps/web/app/v2/slopboy-theme.css` and `apps/web/app/v2/slopboy-components.css`; keep surfaces border-first and shadow-free, headers semi-glassy without `box-shadow`, display headings at refined `400` weight, and avoid inventing duplicate page-local button/input/card classes.
- New game URLs use **immutable server-issued UUID game IDs**, never game title/slug. Versioned immutable revision IDs and ownership are distinct from cover/title.
- AI creates games using approved **game framework templates**, not standalone HTML/CSS/JS websites; manual Paste Code and OAuth MCP share the same source ingestion, build and safety checks.
- Games are **private by default**. Explicit friend permissions and separately reviewed public release; no untrusted game code executing in privileged Next, Neon, CI or MCP contexts. A private draft is not automatically safe to preview.
- **Device emulator constraints (per generation):** enforce **logical display resolution, indexed colors, aspect ratio, and physical input mapping only** — never invent hardware CPU, RAM, ROM, save, audio voice or FPS caps. **`160 × 144` with 4 indexed shades is specific to the first handheld (`Slopboy 1000`) only**, not a platform-wide ceiling; later handheld generations will step up in resolution, color depth, and controls (inspired by historical handheld evolution, without cloning commercial hardware or necessarily targeting modern flagship specs — each generation is studied before adoption). Host security/storage quotas are separate.
- **Devices locker (`/devices`):** intended to display the player's owned/unlocked handhelds alongside locked future devices once progression/unlocks arrive; do not treat `/devices` as a duplicate home page. Current copy across `/` and early device concepts is exploratory placeholder copy, not a locked final hardware spec.
- [ADR-006](docs/architecture/adr-006-game-save-management.md): respect reviewed per-game save capabilities; distinguish live manual capture from backing up an autosave; keep old saves and explicit compatibility.
- Keep offline guest gameplay/saves. Cloud sync is opt-in and cannot silently overwrite local saves or claim success without backend confirmation.
- **Vercel** hosts Next.js now; **Render** is only a possible alternative for frontend hosting later. **Neon** is the separate candidate for database/auth/storage/MCP functions.
- No paid infrastructure or model API assumed. Do not add permanent multiplayer servers or expensive dependencies because a distant feature is on the roadmap.

## Concurrent AI agents (Sprint 2)
- **One writer per Issue and branch.** Check [#77](https://github.com/MohamedXIV/slopboy/issues/77) and the target Issue for existing claims before starting; comment `CLAIM: agent / Issue # / branch / file scope / exact base SHA`.
- Never commit to another agent's branch or force-push integration branches. Avoid shared API/CI/schema files concurrently; split tasks and use PRs with explicit dependencies.
- Integration branch `integrate/sprint-2-baseline` belongs to the completed #77 gate. PRs #91 and #97 are merged. Live account authorization has its own acceptance checks.
- Gemini can independently handle #29 MCP **schemas/tests only** or #33 browser **hostile security fixtures only**, after separate Issue claims. No unapproved real write tools or relaxation of sandbox security.
- `main` and Vercel Production remain release targets, not direct work branches. During the owner-approved experimental/pre-public-launch period, use **production-first**: land focused PRs after exact-head checks, then perform hosted acceptance on the canonical Production deployment. No dedicated hosted Preview environment is required; existing Preview deployments may remain. Destructive changes, paid upgrades, and expanding permissions still require explicit approval. Revisit environment separation before public launch.
- Separate experimental work (KAPLAY adapter, OAuth mock verification, migration schema) from verified real external services and account access.

## Workflow
- Read the task's GitHub Issue/parent Epic and existing code before changing files; avoid unrelated refactors.
- Prefer substantial but focused, tested slices. Keep modules cohesive; no giant monoliths, magic constants, or forests of trivial wrappers.
- Maintain real browser/TypeScript/security/offline regression checks, migration notes and honest status. Distinguish actual code from proposals, prototypes and unverified claims.
- If a current decision affects a deferred feature in the Long-Term Vision, retain a simple versioned extension point or record the conflict; **do not build an unused subsystem**.
- Do not expose design principles as repetitive player-facing copy. Show game qualities through real systems and natural UI behavior.

## Planning change control
When new long-term product ideas are accepted: (1) update [Long-Term Vision](docs/product/long-term-vision.md), (2) link a GitHub Epic/Issue, (3) update [ROADMAP.md](ROADMAP.md) with priority/dependency, (4) note any architecture contract changes in an ADR. **Never silently replace the agreed direction.**

Historical [docs/platform-constitution.md](docs/platform-constitution.md) predates the display-only/agent-native decisions. Its conflicting v0.1 hardware limits and deferred-backend assumptions are superseded by the current ADRs and Roadmap.
