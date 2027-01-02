# Neon private-source build provider

## Purpose and boundaries

Private KAPLAY source is compiled by a dedicated Neon Function instead of running the TypeScript compiler inside the Next.js request process.

The app remains authoritative for identity, email verification, owner-only game queries, source revision lookup, quotas, idempotency and persistence. It sends only this payload to Neon:

- `engine`
- `version`
- `language`
- `source`

No actor ID, game ID, revision ID, submission ID, session token, database URL or application secret is sent. The Function's public HTTPS URL is protected by a server-to-server bearer secret. Neon documents that Function URLs are public and the handler must authenticate incoming requests itself: https://neon.com/docs/compute/functions/authentication

## What runs where

1. Next.js authenticates the user and completes the existing authorization and ownership checks.
2. Next.js calls `runPrivateSourceBuild` with the exact four-field compiler input.
3. The Neon Function validates the bearer token, request shape, content type and byte limits. It admits at most four compiler workers in that isolate.
4. The Function starts `worker.cjs` in a separate Node.js process with only `PATH`, `HOME`, `TMPDIR` and `LANG` in its environment.
5. The worker calls the existing `runIsolatedPrivateSourceBuild` implementation. The Function parent kills it with `SIGKILL` at the 12-second wall-clock boundary and caps stdout.
6. The app validates the result structure, the bundle's deterministic digest, its source digest against the exact submitted source, and its pinned engine/template metadata before using it.

The worker performs static validation and transpilation only. It does not evaluate the submitted module, execute game code, install dependencies, run package scripts or fetch arbitrary packages. A source containing an infinite loop can be parsed and transpiled, but the loop is never run.

The private source remains untrusted after compilation. Actual game execution stays in Slopboy's browser opaque-origin sandbox and is governed by its separate runtime security boundary.

## Why the Function is on a separate Neon project

Neon injects connection strings and other service credentials into Function process environments when those services are enabled on the branch. See [Neon Function environment variables](https://neon.com/docs/compute/functions/environment-variables).

For Slopboy, use a dedicated empty Neon project for the private build Function, not `slopboy-dev` or the production database project. The Function parent can still receive credentials for its own empty Neon project; it does not use them. The child process receives an explicit environment allowlist, so it does not inherit even those credentials.

Do not add the builder Function to the existing `neon.ts` configuration for Slopboy. That configuration also declares the existing MCP Function. Deploy the builder by its own slug with `neon functions deploy`, which deploys one Function directly and does not apply the complete `neon.ts` branch policy.

## Limits enforced by the Function

| Limit | Value |
|---|---:|
| Source bytes | 65,536 |
| HTTP body bytes | 72 KiB |
| Worker stdout | 192 KiB |
| Active workers per Function isolate | 4 |
| Parent hard timeout | 12,000 ms |
| Existing inner builder timeout | 4,000 ms |
| Runtime | Node.js 24 |

The four-worker admission limit is per isolate, not a global project-wide queue. Neon can serve multiple requests in an isolate and scale out to additional isolates. The app's existing request/owner limits remain important; a future global queue or cross-isolate quota can be added if measured traffic requires it. Neon runtime and concurrency details: https://neon.com/docs/compute/functions/reference/runtime-limits

## Configuration

Add these to the server environment only. Never use a `NEXT_PUBLIC_*` prefix:

```dotenv
PRIVATE_SOURCE_BUILD_URL=https://<branch>-privatebuild.compute.<cell>.neon.tech/
PRIVATE_SOURCE_BUILD_TOKEN=<long-random-server-to-server-secret>
```

Set `PRIVATE_SOURCE_BUILD_TOKEN` as a write-only Neon Function secret. Set the matching URL and token in Vercel Preview/Production server environment variables only when that environment is ready to use the provider.

Behavior when configuration is absent:

- Local development and tests: use the existing in-process static builder so contributors do not need Neon credentials to run the test suite.
- Production: fail closed with HTTP 503. Never fall back to compiling user source inside the Next.js process.
- Partial configuration: fail closed in every environment.

The secret must be unique to this Function and must not be reused as a database password, Neon API key or user authentication secret. Rotate it by redeploying the Function with a new value, then update the corresponding app environment variable.

## Build and deploy

Build the Function package from the Slopboy repository:

```sh
npm ci
npm run private-source-build:package
```

The script creates:

- `functions/private-source-build/dist/index.mjs`
- `functions/private-source-build/dist/worker.cjs`

The worker is bundled with pinned esbuild 0.25.12 for Node.js 24. The deploy folder is prebuilt and its entry point is named `index.mjs`.

Use a separate deployment working directory linked to the dedicated empty Neon project and the intended branch. Do not change the repository's existing Neon link. From that linked context, deploy only this Function:

```sh
neon functions deploy privatebuild \
  --src /absolute/path/to/slopboy/functions/private-source-build/dist \
  --no-bundle \
  --env "PRIVATE_SOURCE_BUILD_TOKEN=$PRIVATE_SOURCE_BUILD_TOKEN" \
  --branch <dedicated-branch> \
  --wait
```

The slug `privatebuild` is permanent once first deployed. `--no-bundle` is intentional: the package step already built the worker, and Neon must ship the directory as-is. Neon documents that `--no-bundle` accepts a prebuilt directory with `index.mjs` or `index.js`: https://neon.com/docs/compute/functions/deploy

Check the result and copy `invocation_url` into `PRIVATE_SOURCE_BUILD_URL`:

```sh
neon functions get privatebuild -o yaml
```

Do not run `neon deploy` or `neon config apply` from the Slopboy repository for this operation. Those commands apply every Function declared by `neon.ts`, including the existing MCP Function. Do not deploy the PR's Function to `slopboy-dev` or production as part of this change.

## Staging verification

After deploying to a dedicated empty Neon project/branch:

1. Confirm the deployment state is `completed`.
2. Confirm a request without a bearer token returns 401.
3. Confirm a valid pinned KAPLAY source returns a ready bundle.
4. Confirm `eval`, `fetch`, `node:fs` and oversized input are rejected.
5. Confirm a `while(true)` source is only transpiled and never executed.
6. Confirm four simultaneous valid builds produce the same deterministic bundle digest.
7. Confirm the hard parent timeout kills a deliberately stuck child process.
8. Configure the matching URL/secret in a Preview environment and verify owner, foreign-owner and unauthenticated behavior through the actual Next.js routes.

No production environment is activated by this document or by PR #210. Production activation is a separate release step after review and successful staging integration.
