import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import os from "node:os";
import test from "node:test";

test("final provider capacity workload is bounded, deterministic, and secret-free", () => {
  const result = spawnSync(
    process.execPath,
    ["--experimental-strip-types", "tools/provider-final-round.ts"],
    {
      cwd: process.cwd(),
      encoding: "utf8",
      timeout: 120_000,
      maxBuffer: 64 * 1024,
      windowsHide: true,
      env: {
        PATH: process.env.PATH ?? "",
        HOME: process.env.HOME ?? os.tmpdir(),
        TMPDIR: os.tmpdir(),
        LANG: "C.UTF-8",
        PROVIDER_LAB_PROVIDER: process.env.GITHUB_ACTIONS
          ? "github-actions-ubuntu-latest"
          : "local-test-runner",
        PROVIDER_LAB_SLOT: "1",
      },
    },
  );

  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stderr);
  const prefix = "PROVIDER_FINAL_ROUND_RESULT=";
  const line = result.stdout.split("\n").find((item) => item.startsWith(prefix));
  assert.ok(line, "benchmark did not emit its structured report");
  const report = JSON.parse(line.slice(prefix.length));

  assert.equal(report.schemaVersion, 1);
  assert.equal(report.parallelWorkersPerSlot, 4);
  assert.equal(report.checks.allBuildsReady, true);
  assert.equal(report.checks.deterministicBuildDigest, true);
  assert.equal(report.checks.cacheContractPassed, true);
  assert.equal(report.checks.admissionContractPassed, true);
  assert.equal(report.sourceExecution, "not-performed");
  assert.equal(report.playerDataUsed, false);
  assert.equal(report.secretsPassedToChildren, false);
  console.log(line);
});
