# Provider Final Capacity Round

## Scope and safety

Final round for PR #209. This is a repository-owned benchmark, not a production provider adapter and not a player-facing execution service.

- Each slot has four parallel Node worker processes.
- Each Vercel slot is a separate 4 vCPU / 8 GiB ephemeral Sandbox; five were run concurrently (20 nominal vCPU total).
- GitHub's existing P0 validation workflow runs one standard `ubuntu-latest` job (4 vCPU / 16 GiB); a five-job matrix was not added because the connected GitHub integration rejected changes under `.github/workflows` for lack of workflow-file write permission. No permission bypass or scope expansion was attempted.
- Synthetic KAPLAY source only. Game source is never evaluated or executed.
- No player data, application credentials, secrets, or production database access.
- Child processes receive a small allowlisted environment; the parent never copies a token or credential into a child.
- The Vercel jobs use `deny-all` egress and ephemeral non-persistent Sandboxes.
- Cache, ownership, and admission assertions are explicitly reference models. They are not tests of a production Slopboy cache/admission implementation, which does not yet exist.

## Workload

Each slot runs the same three phases sequentially; each phase has four independent processes in parallel.

1. **CPU:** four processes each perform 100,000 SHA-256 iterations, reporting process CPU time and wall time.
2. **Memory:** four processes each allocate and touch 256 MiB, holding it briefly. Total requested live buffers per slot: 1 GiB.
3. **Real builder:** four processes invoke the existing `runIsolatedPrivateSourceBuild` path through `tools/provider-hostile-build-worker.ts`, using the same synthetic source used in the previous hostile-build round.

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

The existing P0 validation workflow provides one `ubuntu-latest` standard hosted runner. The final-round benchmark was added as a normal Node test so it runs inside that existing CI job without changing workflow YAML.

The five Vercel Sandbox slots above are not compared against five GitHub-hosted jobs: a matrix workflow could not be created with the connected GitHub integration's current permissions. The fair comparison available in this run is therefore **one 4-vCPU GitHub runner against one 4-vCPU Vercel slot**. The full 5-slot Vercel aggregate demonstrates concurrency capacity, not a like-for-like 20-vCPU GitHub comparison.

GitHub documents standard hosted runners for public repositories as free, with `ubuntu-latest` at 4 vCPU / 16 GB RAM / 14 GB SSD. GitHub Free has a total concurrency ceiling of 20 standard runner jobs. The Actions result and per-slot measurements are appended after the P0 workflow completes.

## Interpretation

The Vercel side successfully sustained five concurrent Sandboxes, each with four concurrent build processes and the 1 GiB memory fixture. All produced byte-identical bundle digests. This demonstrates that the tested Hobby Sandbox configuration can host this benchmark at this scale; it does not establish CPU/PID quotas or production tenant isolation.

GitHub Actions has more RAM per standard runner in the tested configuration, and public-repository standard runner minutes are free. It is the stronger fit for Slopboy's trusted repository CI, full tests, browser regressions, and curated fixtures.

It must not be treated as a player-upload execution backend: GitHub's Additional Product Terms prohibit using Actions to provide a standalone/integrated commercial service or as part of a serverless application. A workflow that runs every player's private source as a production service is not an acceptable substitution for a dedicated execution provider.

The cache and admission assertions in this round exercise a small in-memory reference model only. They do not demonstrate an actual production cache, persistence, tenant isolation, durable queue, or provider-quota behavior. Those require a separate implementation and security review.

No player runtime or production path uses either provider in this experiment. Opening/playing a built game still does not create a VM or Actions job.
