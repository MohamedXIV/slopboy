# Provider Final Capacity Round

## Scope and safety

Final round for PR #209. This is a repository-owned benchmark, not a production provider adapter and not a player-facing execution service.

- Each slot has four parallel Node worker processes.
- Each Vercel slot is a separate 4 vCPU / 8 GiB ephemeral Sandbox; five were run concurrently (20 nominal vCPU total).
- GitHub's existing P0 validation workflow runs one standard `ubuntu-latest` job (4 vCPU / 16 GiB); a five-job matrix was not added because the connected GitHub integration rejected writes under `.github/workflows` with HTTP 403 for missing workflow-file permission. No permission bypass or scope expansion was attempted.
- Instead, the benchmark runs as a normal test inside the existing P0 `npm test` step. The measured Actions slot is one runner, not five.
- Synthetic KAPLAY source only. Game source is never evaluated or executed.
- No player data, application credentials, secrets, or production database access.
- Child processes receive a small allowlisted environment; no token or credential is copied into a child.
- The Vercel jobs use `deny-all` egress and ephemeral non-persistent Sandboxes.
- Cache, ownership, and admission assertions are explicitly reference models. They are not tests of a production Slopboy cache/admission implementation, which does not yet exist.

## Workload

Each slot runs the same three phases sequentially; each phase has four independent processes in parallel.

1. **CPU:** four processes each perform 100,000 SHA-256 iterations, reporting process CPU time and wall time.
2. **Memory:** four processes each allocate and touch 256 MiB, holding it briefly. Total requested live buffers per slot: 1 GiB.
3. **Real builder:** four processes invoke the existing `runIsolatedPrivateSourceBuild` path through `tools/provider-hostile-build-worker.ts`, using the same synthetic source as the hostile-build round.

The harness also runs deterministic reference-model checks for authorization-before-cache-lookup, owner-scoped keys, verified-success-only cache entries, in-flight deduplication, version-field invalidation, and bounded global/per-owner admission.

## Vercel Sandbox measurements

Five independently created Hobby Sandboxes ran concurrently, each configured for 4 vCPU, 8 GiB memory, Node 22, `cdg1`, `deny-all` network policy, and `persistent: false`.

| Metric per slot | Mean of 5 | Range |
|---|---:|---:|
| CPU phase wall time | 274.93 ms | 257.81–303.79 ms |
| CPU worker aggregate CPU time | 827.80 ms | 790–861 ms |
| Memory phase wall time | 573.99 ms | 558.05–617.19 ms |
| Observed sum of four worker RSS | 1.281 GB | 1.281–1.282 GB |
| Peak single memory-worker RSS | 320.44 MB | 320.39–320.52 MB |
| Four-build phase wall time | 987.35 ms | 970.79–1,026.04 ms |
| Average individual build time | 63.86 ms | 60.57–68.39 ms |

All five slots reported:
- 4 available parallel workers.
- `memory.max = 8589934592` (8 GiB).
- `cpu.max = max 100000` and `pids.max = max` (no CPU/PID ceiling visible in those cgroup files).
- The same valid bundle digest: `7e0586c75c06b3c70a7c62b4d5cc59af1ea1cc889cc36d418f659313bb207046`.
- All four synthetic builds reached `ready`.
- All reference-model cache and admission assertions passed.

## GitHub Actions measurement

The existing P0 validation workflow ran as **run #473** and completed successfully: [workflow run](https://github.com/MohamedXIV/slopboy/actions/runs/53299892346).

The benchmark ran as part of the existing Unit tests step on one `ubuntu-latest` standard hosted runner:
- Runtime: Node v22.24.0, Linux x64.
- `availableParallelism = 4`.
- Host memory reported by Node: 16,759,398,400 bytes (about 15.61 GiB).
- No cgroup memory, CPU, or PID limit values were visible to this process.
- Four synthetic builds reached `ready`.
- Bundle digest matched the Vercel runs exactly: `7e0586c75c06b3c70a7c62b4d5cc59af1ea1cc889cc36d418f659313bb207046`.
- All cache/admission reference-model assertions passed.

| Metric for one 4-worker slot | GitHub Actions | Vercel Sandbox mean |
|---|---:|---:|
| CPU phase wall time | 387.32 ms | 274.93 ms |
| CPU worker aggregate CPU time | 652 ms | 827.80 ms |
| Memory phase wall time | 675.64 ms | 573.99 ms |
| Observed sum of four worker RSS | 1.282 GB | 1.281 GB |
| Peak single memory-worker RSS | 320.61 MB | 320.44 MB |
| Four-build phase wall time | 1,459.69 ms | 987.35 ms |
| Average individual build time | 72.31 ms | 63.86 ms |

**Do not read the timing table as a clean provider speed ranking.** The Actions benchmark ran inside the full P0 unit-test step rather than on a dedicated idle runner; other test files may have overlapped. The Vercel side ran five independent Sandboxes simultaneously, each on its own 4-vCPU allocation. The measurements establish that both environments completed the same workload and produced the same bundle, but they do not isolate hardware-only performance or compare five GitHub jobs against five Vercel VMs.

The GitHub run passed every P0 step: unit tests (348 passed, 0 failed), Chromium isolation, Creator Kit, browser preview, typecheck, lint, production build, runtime UUID/metadata, V2 real-browser regression, KAPLAY/HostSession, offline PWA, and runtime artifact verification.

## Decision and remaining boundary

**Use GitHub Actions as Slopboy's primary repository CI/QA environment.** For this public repository, standard `ubuntu-latest` runners are free, fresh VMs with 4 vCPU and 16 GB RAM; GitHub Free allows up to 20 concurrent standard hosted jobs. That is a strong fit for the project's own unit tests, browser regression, production builds, security fixtures, curated sample cartridges, and repeatable engine/device tests.

**Do not use GitHub Actions as the player-upload build backend.** GitHub's Additional Product Terms say Actions should not be used to provide a standalone or integrated commercial service offering Actions, or as part of a serverless application. A service that starts an Actions job for every player's private source would put Slopboy on the wrong side of that stated boundary. Keep Actions for developing/testing Slopboy itself.

Vercel Sandbox on Hobby offers a more suitable separate execution boundary for untrusted private builds, but with tighter included quotas: 5 active CPU hours/month, 420 GB-hours of provisioned memory/month, 5,000 creations/month, 20 GB data transfer/month, 10 concurrent Sandboxes, and up to 4 vCPU / 8 GB per Sandbox. Cache misses only, strict admission, no secrets/no network, and reliable cleanup remain important. A dedicated execution provider may be preferable if real player demand exceeds those quotas.

The cache and admission assertions in this round exercise an in-memory reference model only. They do not demonstrate an actual production cache, persistence, tenant isolation, durable queue, or provider-quota behavior. Those require a separate implementation and security review.

No player runtime or production path uses either provider in this experiment. Opening or playing a built game still does not create a VM or Actions job. PR #209 remains an open Draft; no production integration or merge was performed.
