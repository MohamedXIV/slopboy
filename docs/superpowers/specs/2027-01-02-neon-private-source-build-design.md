# Neon private source build — design

## Intent

Move server-side static builds for private KAPLAY source drafts from the Next.js request process to a dedicated Neon Function. This reduces the app server's CPU exposure while keeping authentication, ownership checks, source retrieval, and user-facing responses in the existing Slopboy web application.

The Function is a compiler service, not a game execution service. It parses, validates, and transpiles one bounded source file. It never evaluates the submitted program, installs player dependencies, invokes package scripts, or accesses Slopboy's development/production database.

## Goals

- Route both private draft preview builds and manual source validation through the same remote build provider.
- Preserve the current deterministic bundle format, digest, diagnostics, and owner-only access behavior.
- Keep the TypeScript compiler in a killable child process so synchronous CPU work cannot block the HTTP handler's timeout.
- Keep the Neon Function separate from the Slopboy application database. The staging Function lives in a dedicated, empty Neon project in Frankfurt.
- Fail closed in production when the remote provider is not configured; allow the existing local builder only in non-production development/test environments.
- Make packaging and deployment repeatable with the repository's package scripts and Neon CLI.

## Non-goals

- Do not execute game code, browser-preview code, npm scripts, or arbitrary dependencies.
- Do not move authentication, ownership queries, source persistence, or quota enforcement to Neon Functions.
- Do not use Neon Functions as a general-purpose sandbox for arbitrary build tools.
- Do not change the browser opaque-origin runtime, catalog builds, or MCP draft-creation semantics.
- Do not replace Vercel Sandbox as the future option for tasks that genuinely require arbitrary code execution.

## Approaches

1. **Compile inside the Neon Function request process.** Lowest packaging complexity, but a synchronous compiler run can block the event loop, so a JavaScript timeout cannot reliably stop it. Rejected.
2. **Neon Function plus a killable child process.** The Function authenticates the app server, applies byte/concurrency limits, then starts a fixed bundled compiler worker with a minimal environment. The parent process enforces a hard timeout with SIGKILL and caps output. Chosen: it uses the exact existing Slopboy builder while keeping application secrets out of the worker.
3. **Vercel Sandbox per build or GitHub Actions as the player build service.** Stronger VM-level isolation or convenient CI, but unnecessary for the current static-only compiler, more expensive/awkward for each player request, and GitHub Actions is not an appropriate public player-build execution API. Retain Vercel Sandbox as an escape hatch if future builds require arbitrary dependencies or scripts.

## Architecture

1. The Next.js route authenticates the user and performs the existing owner/revision/database checks.
2. The app server sends only the exact private-source build input (engine, version, language, source) to a configured HTTPS Neon Function using a server-only bearer secret. It does not send account IDs, game IDs, database URLs, session tokens, or other app secrets.
3. The Function validates the bearer token and request/body/source limits, then admits at most four active compiler workers per Function isolate.
4. The Function starts its bundled Node 24 worker with only an explicit environment allowlist. The Function process may receive Neon-injected database environment variables because it is attached to a Neon project; the worker must never inherit them. The staging/initial Function project is separate and contains no Slopboy user data.
5. The worker calls the existing `runIsolatedPrivateSourceBuild` / `buildPrivateSourceBundle` implementation. The parent kills it after 12 seconds, rejects oversized output, and returns only the bounded build result.
6. The app server independently verifies the bundle digest before returning it to the authenticated user or accepting the validation result.

## Fixed limits

- Source file: 65,536 UTF-8 bytes (the existing private-source contract).
- HTTP request body: 72 KiB.
- Worker stdout: 192 KiB.
- Active workers per Function isolate: 4.
- Parent hard timeout: 12,000 ms. The builder's existing 4,000 ms timeout remains an inner guard, not the process-kill boundary.
- Runtime: Node.js 24.
- Function authentication: HTTPS + constant-time comparison of a write-only server-to-server bearer secret.
- The worker environment contains only `PATH`, `HOME`, `TMPDIR`, and `LANG`; it must not inherit `DATABASE_URL`, auth secrets, Neon tokens, or other Function environment values.

## Failure behavior

- Missing or partial provider configuration in production: 503; never silently fall back to an in-process production build.
- Missing provider configuration outside production: existing local static builder remains available for local development/tests.
- Invalid or oversized input: 4xx with a bounded diagnostic.
- Full isolate admission: 429.
- Worker timeout: 504.
- Worker crash, malformed output, or digest mismatch: fail closed; do not cache or return a bundle.
- No submitted source or secret values are logged.

## Deployment

Build the Function package with `npm run private-source-build:package`, then deploy only the `privatebuild` function (do not run the full `neon deploy` command because that could also redeploy the existing MCP Function). Use a dedicated empty Neon project/branch in Frankfurt for staging, set `PRIVATE_SOURCE_BUILD_TOKEN` as a Function secret, and configure `PRIVATE_SOURCE_BUILD_URL` plus `PRIVATE_SOURCE_BUILD_TOKEN` as server-only app environment variables. Never configure these in browser-visible `NEXT_PUBLIC_*` variables.

The PR may be reviewed without production activation. Production should only be switched after the Function URL/secret are configured in the Production environment and a live owner-only preview build has been verified.
