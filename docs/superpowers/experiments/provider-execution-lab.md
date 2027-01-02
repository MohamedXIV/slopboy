# Provider Execution Lab

## Purpose
Compare a standard GitHub-hosted Actions runner with a Vercel Sandbox using the same small, dependency-free Node.js probe. This is an evaluation experiment for Slopboy issue #32, not a provider decision.

## Safety limits
- Uses only a synthetic environment canary; never passes production secrets, player source, player data, or credentials.
- Does not execute submitted game JavaScript or build artifacts.
- Writes only to a temporary directory and removes it after the probe.
- The only network request is a bounded GET to `https://example.com/`; it reads no response body.
- Child-process tests are controlled: one exits with code 23; another is terminated by Node's 400 ms child timeout.
- GitHub Actions reuses the existing P0 internal validation workflow: `contents: read`, checkout credentials are not persisted, same-repository PRs only, 12-minute job timeout.
- No artifacts or caches are uploaded. Public Actions logs receive no environment-variable values.

## Same-fixture protocol
The existing GitHub Actions unit-test step invokes `node tools/provider-lab.mjs` through `tests/provider-lab.test.ts`. Run the same command in Vercel Sandbox, setting `PROVIDER_LAB_PROVIDER` to a label and `PROVIDER_LAB_CANARY=synthetic-only-not-a-secret`. The `fixtureSha256` must match. Record Vercel runtime, region, resources, network policy, persistence and timeout separately.

## Measurements
- Runtime identity and advertised CPU/memory.
- Presence-only checks for selected credential variable names; no names or values are printed.
- Synthetic canary visibility.
- Basic filesystem read/write surface.
- Visible cgroup memory, CPU and process limits, when exposed.
- Child exit and timeout handling.
- Outbound network reachability.

## Interpretation caveats
This measures the environment visible to the workload and the platform configuration. It does not prove resistance to kernel exploits, VM/container escape, cross-tenant attacks, or all denial-of-service forms. A visible canary is expected when it is explicitly passed to the workload; production must not place secrets there. A blocked request is evidence for this exact probe and policy, not a complete network audit.

GitHub Actions is tested as a disposable CI job, not approved as a player-facing execution backend. Vercel Sandbox is tested as a private execution environment, not approved as the final build architecture. Decisions still require review of quotas, abuse controls, source privacy, reproducibility, queueing, caching, and platform terms.
