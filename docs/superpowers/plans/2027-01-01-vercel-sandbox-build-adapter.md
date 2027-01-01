# Vercel Sandbox Build Adapter Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move private source validation/transpilation from an application-host child process into one disposable Vercel Sandbox VM per build, preserving deterministic bundle output and owner-only preview behavior.

**Architecture:** The web process remains responsible for authentication, ownership checks, exact revision selection, and persistence/response shaping. A narrow adapter packages a trusted, prebuilt worker runtime (including the pinned TypeScript compiler and the exact cartridge validation modules), uploads only that runtime plus the bounded source request to a fresh Vercel Sandbox, runs it with deny-all egress and OS process limits, and independently validates the returned bundle and digest. Creator source is statically inspected and transpiled only; it is never evaluated in the VM. The same service contract must be used by preview-build and manual paste.

**Tech Stack:** Node.js 24, TypeScript 5.9, `@vercel/sandbox`, Next.js Node runtime, existing cartridge builder and Node test runner.

**Spec:** GitHub Issue #32 — reproducible isolated builds, owner-only preview, shared manual/MCP pipeline, and the existing `docs/architecture/private-build-inputs.md` constraints.

## Global Constraints

- One ephemeral VM per build: 1 vCPU, 2 GiB RAM, 60-second hard session timeout, `networkPolicy: "deny-all"`, `persistent: false`.
- Apply trusted `prlimit` wrapper inside the VM: 64 processes, 20 CPU seconds, 256 file descriptors, 64 MiB per-file size.
- Do not pass database URLs, auth tokens, Vercel credentials, or other application secrets into the VM.
- Do not install packages or access npm/Git/network from the VM; ship a prebuilt, digest-pinned worker runtime.
- Enforce request and response byte caps on both sides; verify the bundle's internal digest and the transport SHA-256 independently in the host process.
- Stop the sandbox in `finally`; preserve no filesystem snapshot.
- Do not execute submitted game code, publish to the public Library, change public execution gates, or treat this adapter as KAPLAY/#4/#33 approval.
- No schema migration or deployment is part of this PR.

## Review Focus

- Oversized or malformed request: reject before upload and fail closed in the worker.
- Missing/corrupt runtime artifact or incompatible Node/compiler version: fail closed as CRASH, never fall back to in-process building.
- Sandbox creation, command, timeout, or stop failure: return a bounded failure; cleanup is attempted on every path.
- Tampered, malformed, oversized, or digest-mismatched worker output: reject before preview/persistence.
- Concurrent builds and repeated manual/preview requests: each receives an isolated ephemeral VM and cannot reuse another request's files or result.

---

### Task 1: Build a deterministic, self-contained worker runtime artifact

**Files:**
- Create: `tools/build-private-source-worker.ts`
- Create: `tools/private-source-worker-entry.ts`
- Modify: `package.json`
- Modify: `tsconfig.tools.json` only if required by the build entry
- Test: `tests/isolated-builder.test.ts` or a focused new `tests/private-source-worker-artifact.test.ts`

**Interfaces:**
- Produces a deterministic archive or single-file artifact containing the trusted worker entry, TypeScript compiler, and the exact transitive cartridge modules needed by `buildPrivateSourceBundle`.
- Emits artifact bytes plus SHA-256; artifact content must not contain submitted source or secrets.
- Worker entry accepts one bounded JSON request on stdin and emits one bounded JSON result on stdout.

- [ ] Add artifact-builder tests asserting stable bytes/digest for identical inputs, pinned compiler version, required module presence, and rejection when an expected module is missing.
- [ ] Run the focused test and observe the expected failure before implementation.
- [ ] Implement the packaging step using the repository's established build tooling; do not install dependencies in the VM.
- [ ] Run the focused tests and verify deterministic artifact digest.
- [ ] Commit: `build: package deterministic private source worker runtime`.

### Task 2: Implement the Vercel Sandbox adapter

**Files:**
- Create: `apps/web/server/vercel-sandbox-private-build.ts`
- Create: `apps/web/server/private-build-worker-contract.ts` if a shared contract is needed
- Modify: `apps/web/package.json`
- Test: focused adapter tests under `tests/`

**Interfaces:**
- `runVercelSandboxPrivateBuild(input: unknown): Promise<SupervisedBuildResult>`.
- Result shape remains compatible with the existing `SupervisedBuildResult` / `PrivateSourceBuildResult` contract.
- The adapter receives only the source request and trusted runtime artifact; it does not receive database or auth context.

- [ ] Add mocked SDK tests for create options, deny-all egress, exact artifact/request upload, command invocation, bounded output read, independent SHA-256 and bundle verification, and stop-in-finally.
- [ ] Add failure tests for create/command/timeout/nonzero exit/missing output/oversize output/tampered digest/cleanup error; observe failures before implementation.
- [ ] Add the SDK as a pinned production dependency and implement a fresh `Sandbox.create` per request with the approved resource policy.
- [ ] Run adapter tests and TypeScript checks.
- [ ] Commit: `feat: add ephemeral Vercel private build sandbox adapter`.

### Task 3: Route all private source build entrypoints through the adapter

**Files:**
- Modify: `apps/web/app/api/manage/games/[gameId]/preview-build/route.ts`
- Modify: `apps/web/server/private-source-request.ts`
- Modify: `tools/isolated-source-build-worker.ts` only if the local supervisor is retained strictly as a test-only implementation
- Modify: `tests/isolated-builder.test.ts`
- Test: existing route/manual submission tests plus adapter contract tests

**Interfaces:**
- Preview and manual paste call the same production private-build service.
- Ownership, verified-email, private-draft and revision checks remain in the web process and occur before sandbox creation.
- No preview link or ready state is returned unless the adapter returns a digest-verified bundle.

- [ ] Add regression tests proving both preview and manual paste use the shared sandbox-backed service, and no production route calls the in-process builder or local child-process supervisor.
- [ ] Run tests and verify the new assertions fail against the current routes.
- [ ] Wire both entrypoints through the adapter without weakening existing auth/ownership checks or changing public Library behavior.
- [ ] Run focused route tests, existing isolated-builder tests, lint, and typecheck.
- [ ] Commit: `feat: route private source builds through sandbox service`.

### Task 4: Document operational limits and verify the complete PR

**Files:**
- Modify: `docs/architecture/private-build-inputs.md`
- Create: `docs/architecture/vercel-sandbox-private-builds.md`
- Modify: `docs/superpowers/plans/2027-01-01-vercel-sandbox-build-adapter.md` only to mark completed steps

- [ ] Document the exact resource policy, no-network/no-secret guarantees, worker artifact provenance, timeout/failure mapping, cleanup, quota behavior, and rollback.
- [ ] Explicitly distinguish the adapter proof from durable queued jobs, public execution approval, WebKit/mobile acceptance, and the remaining #4/#33/#45 gates.
- [ ] Run `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build` where the available environment permits; record exact results and any infrastructure-only blockers.
- [ ] Inspect the full diff for accidental secrets, fallback paths, permission changes, or public execution changes.
- [ ] Commit: `docs: document Vercel sandbox private build boundary`.

## Completion Contract

A focused Draft PR against `main` demonstrates that both manual and owner-preview build requests use a fresh Vercel Sandbox with deny-all egress, no application secrets, bounded runtime and IO, deterministic trusted worker artifact, independently verified bundle digest, and guaranteed cleanup attempts. Existing auth/ownership behavior remains intact. The PR must not claim that all of Issue #32 is closed: durable asynchronous job persistence, engine-adapter approval, public release, and cross-browser/device security gates remain explicitly open.
