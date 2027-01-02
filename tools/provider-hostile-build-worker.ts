import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { runIsolatedPrivateSourceBuild } from "../packages/cartridge/src/isolated-builder.ts";

async function main() {
  const input = JSON.parse(readFileSync(0, "utf8"));
  const started = performance.now();
  const result = await runIsolatedPrivateSourceBuild(input);
  const memory = process.memoryUsage();

  const report = {
    schemaVersion: 1,
    status: result.status,
    state: result.state,
    code: result.status === "failed" ? result.code : null,
    bundleDigest: result.status === "ready" ? result.bundle.bundleDigest : null,
    sourceDigest: result.status === "ready" ? result.bundle.sourceDigest : null,
    transitions: result.transitions.map((transition) => transition.state),
    elapsedMs: Math.round((performance.now() - started) * 100) / 100,
    rssBytes: memory.rss,
    heapUsedBytes: memory.heapUsed,
  };

  // Never print submitted source or diagnostics that might echo player content.
  process.stdout.write(JSON.stringify(report) + "\n");
}

main().catch((error) => {
  process.stderr.write("provider-hostile-build-worker failed: " +
    (error instanceof Error ? error.name : "UnknownError") + "\n");
  process.exitCode = 1;
});

