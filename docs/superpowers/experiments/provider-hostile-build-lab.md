# Provider Hostile Build Lab

## Purpose and safety boundary

This experiment extends the provider comparison from an environment probe to Slopboy's real private-source validation/transpilation path. It is not a production feature and does not select or approve a provider.

- Runs the existing `runIsolatedPrivateSourceBuild` contract against synthetic TypeScript inputs only.
- Does not evaluate, import, or execute submitted game JavaScript. One fixture contains a top-level `throw`; a successful build demonstrates that the builder treats it as source text.
- Does not use player data, production credentials, or real secrets.
- The child worker prints only status, failure code, content digests, timings, and memory measurements. It never prints source text or diagnostic strings.
- The test starts a fresh Node child for each source fixture with `--max-old-space-size=192` and a 7-second parent timeout. This is a lab harness, not a claim that the current production preview route already uses this exact worker process.
- A separate hanging child is terminated by the parent after a 350ms timeout.

## Fixtures

| Fixture | Expected / observed result |
|---|---|
| Valid KAPLAY source | `ready` |
| Top-level throw sentinel | `ready`; code was not executed |
| Wide AST (1,200 declarations) | `ready` |
| Maximum accepted source (65,536 bytes) | `ready` |
| Deep AST (6,000 nested parentheses) | `failed / CRASH`, controlled lifecycle |
| Forbidden `fetch()` | `failed`, static validation |
| Source over 65,536 bytes | `failed`, input bound |
| Identical valid input repeated | Same bundle digest |
| Hanging child | Parent timeout terminates child |

The deep-AST fixture exposed a useful distinction: calling `buildPrivateSourceBundle` directly in a child initially caused that child to exit non-zero. The route-level `runIsolatedPrivateSourceBuild` wrapper caught the thrown exception and returned a normal `failed / CRASH` result with `queued -> building -> failed` transitions. This does not eliminate the need for an OS-level parent supervisor: a `Promise.race` timeout cannot interrupt synchronous CPU-bound work already executing on the same event loop.

## Vercel Sandbox result

Measured on the isolated deny-network session:

- Runtime: Node v22.24.0, amd64, region `cdg1`
- Sandbox allocation: 1 vCPU, 2,048 MiB memory
- Network policy: `deny-all`
- External `fetch('https://example.com/')`: blocked (Node fetch rejected)
- Visible cgroup values:
  - `memory.max = 2147483648` (2 GiB)
  - `cpu.max = max 100000` (no CPU quota visible through this cgroup file)
  - `pids.max = max` (no PID ceiling visible through this cgroup file)

Observed build measurements (not performance guarantees):

- Valid source: about 60 ms; child RSS about 163 MB
- Wide AST: about 669 ms; child RSS about 171 MB
- Maximum-size accepted source: about 96 ms
- Deep AST: controlled `CRASH` after about 13 ms

Deterministic digests from the Vercel run:

- Valid bundle: `7e0586c75c06b3c70a7c62b4d5cc59af1ea1cc889cc36d418f659313bb207046`
- Valid source: `dc5f2e6be6d515b53e1e8e5386daf551a495acd9c9f02fe2420ed415daa5a216`
- Wide AST bundle: `4a9e5e7d2a791eb7db7611a45056216cfc6e820d6b0682b9f1c5229cdf5319f2`
- Maximum-size bundle: `014c37f3a47a4f9e57a7b02c29baca57ac5594c9111431ba1f57cadbb023596e`

The full Slopboy test suite also passed inside this deny-network Sandbox: 346 tests, 345 passed, 0 failed, 1 skipped. `npm run typecheck` passed after tightening the test-harness types. The focused hostile-build test passed as well.

## GitHub Actions result

Pending the run triggered by this experiment commit. The same test is included in the existing `npm test` step; its provider label is inferred from `GITHUB_ACTIONS`. Record the exact run and digest comparison here after CI completes.

The previous P0 workflow run (before these hostile-build fixtures were added) passed unit tests, browser isolation regression, Creator Kit round-trip, creator-preview browser smoke, typecheck, lint, production build and runtime/auth route smoke. It failed later in the unrelated `security:v2-browser` step with `Database-backed library contains duplicate cartridge entries`. That failure is kept separate from this provider lab.

## Interpretation and remaining gaps

This proves only the behavior of the tested code, runtime version, fixture set, and Vercel Sandbox policy. It does not prove VM-escape resistance, cross-tenant isolation, complete network containment, or general resistance to denial of service.

Not yet tested:
- provider-side CPU hard limits and process-count ceilings;
- process-tree termination under a fork bomb or detached descendants;
- concurrent admission, per-owner quotas, and back-pressure;
- cache key correctness, owner isolation, and concurrent build deduplication;
- provider quota exhaustion and retry behavior;
- cross-tenant boundary attacks;
- actual production integration and platform terms review.

No provider is approved for player-facing builds by this experiment. The current browser runtime remains separate from this build experiment; neither provider is used per player or per play session.
