import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

test("provider execution lab emits a bounded, secret-free environment report", () => {
  const result = spawnSync(process.execPath, ["tools/provider-lab.mjs"], {
    cwd: process.cwd(), encoding: "utf8", timeout: 8000,
    env: {
      ...process.env,
      PROVIDER_LAB_PROVIDER: process.env.CI ? "github-actions-ubuntu-latest" : "local-test-runner",
      PROVIDER_LAB_CANARY: "synthetic-only-not-a-secret",
    },
  });
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.schemaVersion, 1);
  assert.match(report.fixtureSha256, /^[a-f0-9]{64}$/);
  assert.equal(report.environmentExposure.syntheticCanaryVisible, true);
  console.log(`PROVIDER_LAB_RESULT=${JSON.stringify(report)}`);
});
