# Neon Private Source Build Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Route both private-source build entrypoints through a dedicated Neon Function that runs the existing static compiler in a bounded child process.

**Architecture:** Next.js keeps authentication, ownership checks, database reads, and response shaping. It sends only the four-field compiler input to an HTTPS Neon Function, which admits bounded work and launches a bundled Node 24 worker with a minimal environment. The app verifies the deterministic bundle digest before trusting the result.

**Tech Stack:** Node.js 24 Neon Function, TypeScript, existing Slopboy cartridge builder, esbuild for the deploy-time worker bundle, Node test runner, Next.js server routes.

**Spec:** `docs/superpowers/specs/2027-01-02-neon-private-source-build-design.md`

## Global Constraints

- The private source input remains limited to 65,536 UTF-8 bytes.
- The Function request body is limited to 72 KiB and worker stdout to 192 KiB.
- At most four worker processes run concurrently per Function isolate.
- The parent process kills the worker after 12,000 ms; the existing 4,000 ms builder timer is not the hard process boundary.
- The runtime is Node.js 24.
- The Function uses a server-to-server bearer secret; it never trusts browser-supplied identity.
- The child environment is restricted to `PATH`, `HOME`, `TMPDIR`, and `LANG`.
- No player source is executed, no dependency/package script is run, and no Slopboy application database credential is passed to the worker.
- Missing remote configuration is allowed to use the local builder only outside production. Production fails closed with 503.
- Do not edit `main`, deploy a Function to `slopboy-dev`/production, or change production Vercel environment variables in this implementation branch.

## Review Focus

1. A worker timeout must SIGKILL the child even when the compiler blocks its event loop; the Function request handler must remain responsive.
2. The Neon Function's host environment may contain automatically injected database variables; none may be inherited by the child process.
3. Invalid, oversized, malformed, or secret-bearing source must not be echoed into logs or returned as unbounded diagnostics.
4. A tampered, malformed, or mismatched bundle digest must never be accepted by the app server.
5. Missing/partial configuration, provider 429/504, and concurrent requests must fail predictably without falling back to in-process production compilation.

---

### Task 1: Neon Function and build package

**Files:**
- Create: `functions/private-source-build/index.mjs`
- Create: `functions/private-source-build/worker.ts`
- Create: `tools/build-private-source-function.ts`
- Modify: `package.json`
- Modify: `package-lock.json`
- Test: `tests/private-source-function.test.ts`

**Interfaces:**
- Produces `createPrivateSourceBuildHandler({ env?, runWorker? })` and a default Neon Function `fetch(request)` handler.
- The handler accepts only an authorized POST JSON build input and returns a bounded `IsolatedBuildJobResult`-shaped JSON response.
- The injected `runWorker(input)` dependency is test-only; production spawns the bundled `worker.cjs`.
- The worker reads one JSON request from stdin and invokes the existing `runIsolatedPrivateSourceBuild` implementation.

- [ ] **Step 1: Write failing handler tests** for unauthenticated requests, method/content-type rejection, oversized body/source rejection, worker admission limit, and the worker environment allowlist.
- [ ] **Step 2: Run** `node --experimental-strip-types --test tests/private-source-function.test.ts`; confirm the failures are caused by the missing handler contract.
- [ ] **Step 3: Implement** the Node 24 handler with constant-time bearer verification, 72 KiB body cap, 65,536-byte source cap, four active workers per isolate, 192 KiB stdout cap, 12-second parent timeout/SIGKILL, and no source/secret logging.
- [ ] **Step 4: Implement** the worker using the existing builder and add the esbuild package script that emits `dist/index.mjs` and `dist/worker.cjs` for deployment with Neon CLI `--no-bundle`.
- [ ] **Step 5: Run** the focused function tests and `npm run private-source-build:package`; verify both deploy files exist and the worker bundle is non-empty.
- [ ] **Step 6: Commit** the Function, package script, dependency lockfile, and tests.

### Task 2: App-side Neon provider adapter

**Files:**
- Create: `apps/web/server/private-source-build.ts`
- Test: `tests/private-source-build-provider.test.ts`

**Interfaces:**
- Produces `runPrivateSourceBuild(input, options?) -> Promise<IsolatedBuildJobResult>`.
- `options` supports injected env/fetch for deterministic unit tests.
- The remote request contains only `engine`, `version`, `language`, and `source`; it uses a server-only bearer secret and rejects redirects.
- The adapter verifies the returned bundle digest with `verifyPrivateSourceBundle`.
- Provider/config/transport failures throw a typed provider error so routes can return 503 without disguising them as database failures.

- [ ] **Step 1: Write failing tests** for local non-production fallback, partial/missing production configuration, the exact remote request contract, provider timeout/429/504, bounded response parsing, and digest mismatch.
- [ ] **Step 2: Run** `node --experimental-strip-types --test tests/private-source-build-provider.test.ts`; confirm expected failures.
- [ ] **Step 3: Implement** the provider adapter with HTTPS URL validation, a 15-second request deadline, a 192 KiB response cap, strict response validation, and fail-closed production behavior.
- [ ] **Step 4: Run** the focused adapter tests and commit.

### Task 3: Route both build entrypoints through the provider

**Files:**
- Modify: `apps/web/app/api/manage/games/[gameId]/preview-build/route.ts`
- Modify: `apps/web/server/private-source-request.ts`
- Modify: `tests/isolated-builder.test.ts`
- Test: `tests/private-source-build-routes.test.ts`

**Interfaces:**
- Both route paths call `runPrivateSourceBuild`.
- Authentication, email verification, owner-only SQL, revision lookup, source validation, save transaction, and existing HTTP response shapes remain in Next.js.
- The app never sends user/game/account identifiers or database credentials to Neon.

- [ ] **Step 1: Add failing route-contract tests** proving both endpoints use the shared provider and that owner checks remain before any build request.
- [ ] **Step 2: Run** `node --experimental-strip-types --test tests/isolated-builder.test.ts tests/private-source-build-routes.test.ts`; confirm the new route contract fails.
- [ ] **Step 3: Replace** direct in-process calls in both endpoints with `runPrivateSourceBuild`; map provider errors to `BUILD_PROVIDER_UNAVAILABLE` / 503 and preserve compiler diagnostics/status behavior.
- [ ] **Step 4: Run** the focused route tests, existing private-source tests, and commit.

### Task 4: Configuration and operating documentation

**Files:**
- Modify: `.env.example`
- Modify: `docs/architecture/private-source-drafts.md`
- Create: `docs/architecture/neon-private-source-build.md`

- [ ] **Step 1: Document** `PRIVATE_SOURCE_BUILD_URL` and `PRIVATE_SOURCE_BUILD_TOKEN` as server-only configuration.
- [ ] **Step 2: Document** the dedicated empty Neon project requirement, Node 24 package/deploy commands, secret setup, staging verification, and the production activation gate. Explicitly warn not to run full `neon deploy` when only updating this Function because the repository also declares the MCP Function.
- [ ] **Step 3: Update** the private-source architecture doc so it distinguishes validation/building from game execution and reflects the remote preview builder.
- [ ] **Step 4: Run** `npm test`, `npm run typecheck`, and `npm run lint`; review the branch diff and commit.

## Final verification

- Confirm the Function package builds on Node 24 and the Function tests pass.
- Confirm local adapter tests pass with no provider configured in non-production mode.
- Confirm production mode without URL/token fails closed.
- Confirm both Next.js routes use the shared provider and preserve all authentication/ownership checks.
- Confirm bundle tampering is rejected by the app adapter.
- Do not deploy to `slopboy-dev` or production from this PR. The staging Function deployment and its HTTPS URL/secret are a separate post-merge environment operation.
