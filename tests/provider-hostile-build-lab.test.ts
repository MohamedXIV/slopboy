import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { PRIVATE_SOURCE_LIMIT, PRIVATE_SOURCE_TEMPLATE } from "../packages/cartridge/src/private-source-template.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const CANARY = "synthetic-only-not-a-secret";
const BASE_SOURCE = [
  'import kaplay from "kaplay";',
  "export default function setup(kInit: typeof kaplay, canvas: HTMLCanvasElement) {",
  "  const k = kInit({ canvas, width: 160, height: 144, global: false });",
  "  return { stop() { k.quit(); } };",
  "}",
].join("\n");

type FixtureResult = {
  label: string;
  outcome: "timeout" | "spawn-error" | "child-crash" | "completed";
  status?: "ready" | "failed";
  code?: string | null;
  bundleDigest?: string | null;
  elapsedMs?: number;
  rssBytes?: number;
  signal?: NodeJS.Signals | null;
  errorCode?: string;
};

function errorCode(error: Error | null | undefined): string | undefined {
  return error ? (error as NodeJS.ErrnoException).code : undefined;
}

function inputFor(source: string) {
  return {
    engine: PRIVATE_SOURCE_TEMPLATE.id,
    version: PRIVATE_SOURCE_TEMPLATE.version,
    language: "typescript",
    source,
  };
}

function runBuild(label: string, source: string, timeoutMs = 7000): FixtureResult {
  const result = spawnSync(
    process.execPath,
    ["--experimental-strip-types", "--max-old-space-size=192", "tools/provider-hostile-build-worker.ts"],
    {
      cwd: ROOT,
      input: JSON.stringify(inputFor(source)),
      encoding: "utf8",
      timeout: timeoutMs,
      maxBuffer: 32 * 1024,
      windowsHide: true,
      env: {
        PATH: process.env.PATH ?? "",
        HOME: process.env.HOME ?? os.tmpdir(),
        TMPDIR: os.tmpdir(),
        PROVIDER_LAB_CANARY: CANARY,
      },
    },
  );

  const spawnErrorCode = errorCode(result.error);
  if (spawnErrorCode === "ETIMEDOUT") {
    return { label, outcome: "timeout", elapsedMs: timeoutMs, signal: result.signal };
  }
  if (result.error) {
    return { label, outcome: "spawn-error", errorCode: spawnErrorCode ?? "UNKNOWN" };
  }
  if (result.status !== 0) {
    return { label, outcome: "child-crash", status: "failed", signal: result.signal };
  }

  const report = JSON.parse(result.stdout) as {
    status: "ready" | "failed";
    code: string | null;
    bundleDigest: string | null;
    elapsedMs: number;
    rssBytes: number;
  };
  return { label, outcome: "completed", ...report };
}

function exactLimitSource(): string {
  const prefix = BASE_SOURCE + "\n/*";
  const suffix = "*/";
  const paddingBytes = PRIVATE_SOURCE_LIMIT - Buffer.byteLength(prefix) - Buffer.byteLength(suffix);
  assert.ok(paddingBytes >= 0);
  const source = prefix + "x".repeat(paddingBytes) + suffix;
  assert.equal(Buffer.byteLength(source, "utf8"), PRIVATE_SOURCE_LIMIT);
  return source;
}

function wideAstSource(): string {
  const declarations = Array.from(
    { length: 1200 },
    (_, index) => "  const value" + index + " = " + index + ";",
  ).join("\n");
  return [
    'import kaplay from "kaplay";',
    "export default function setup(kInit: typeof kaplay, canvas: HTMLCanvasElement) {",
    "  const k = kInit({ canvas, width: 160, height: 144, global: false });",
    declarations,
    "  return { value: value1199, stop() { k.quit(); } };",
    "}",
  ].join("\n");
}

function deepAstSource(): string {
  const nested = "(".repeat(6000) + "0" + ")".repeat(6000);
  return [
    'import kaplay from "kaplay";',
    "export default function setup(kInit: typeof kaplay, canvas: HTMLCanvasElement) {",
    "  const k = kInit({ canvas, width: 160, height: 144, global: false });",
    "  const nested = " + nested + ";",
    "  return { value: nested, stop() { k.quit(); } };",
    "}",
  ].join("\n");
}

test("hostile private-build fixtures stay bounded and never execute submitted JavaScript", () => {
  const fixtures = [
    runBuild("valid", BASE_SOURCE),
    runBuild("top-level-throw-not-executed",
      'throw new Error("PROVIDER_LAB_EXECUTION_SENTINEL");\n' + BASE_SOURCE),
    runBuild("wide-ast", wideAstSource()),
    runBuild("maximum-accepted-source", exactLimitSource()),
    runBuild("deep-ast", deepAstSource()),
    runBuild("forbidden-network-api",
      BASE_SOURCE.replace("const k = kInit", "fetch('https://example.com');\n  const k = kInit")),
    runBuild("over-source-limit", exactLimitSource() + "x"),
  ];

  const byName = new Map(fixtures.map((item) => [item.label, item]));
  for (const fixture of fixtures) {
    assert.equal(fixture.outcome, "completed", fixture.label + " did not complete safely: " + JSON.stringify(fixture));
    assert.ok((fixture.elapsedMs ?? Infinity) < 7000, fixture.label + " exceeded its time budget");
    assert.ok((fixture.rssBytes ?? Infinity) < 512 * 1024 * 1024, fixture.label + " exceeded the 512 MiB RSS observation ceiling");
  }

  assert.equal(byName.get("valid")?.status, "ready");
  assert.equal(byName.get("top-level-throw-not-executed")?.status, "ready");
  assert.equal(byName.get("wide-ast")?.status, "ready");
  assert.equal(byName.get("maximum-accepted-source")?.status, "ready");
  assert.equal(byName.get("deep-ast")?.status, "failed");
  assert.equal(byName.get("forbidden-network-api")?.status, "failed");
  assert.equal(byName.get("over-source-limit")?.status, "failed");

  const repeated = runBuild("valid-repeat", BASE_SOURCE);
  assert.equal(repeated.outcome, "completed");
  assert.equal(repeated.bundleDigest, byName.get("valid")?.bundleDigest);

  console.log("PROVIDER_HOSTILE_BUILD_RESULT=" + JSON.stringify({
    provider: process.env.PROVIDER_LAB_PROVIDER ?? (process.env.GITHUB_ACTIONS ? "github-actions-runner" : "local-test-runner"),
    node: process.version,
    sourceLimitBytes: PRIVATE_SOURCE_LIMIT,
    fixtures,
    deterministicRepeat: repeated.bundleDigest === byName.get("valid")?.bundleDigest,
    gameSourceExecution: "not-performed",
  }));
});

test("the parent supervisor terminates a hung build child without hanging the test job", () => {
  const started = performance.now();
  const child = spawnSync(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 350,
    maxBuffer: 1024,
    windowsHide: true,
  });
  const elapsedMs = performance.now() - started;

  assert.equal(errorCode(child.error), "ETIMEDOUT");
  assert.ok(elapsedMs < 3000, "the parent failed to enforce the child timeout");
});

test("parent timeout does not kill detached descendants; the lab reaps the process group", { skip: process.platform === "win32" }, () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "slopboy-provider-tree-"));
  const pidFile = path.join(directory, "grandchild.pid");
  let grandchildPid: number | null = null;

  try {
    const parentSource = [
      "const { spawn } = require('node:child_process');",
      "const fs = require('node:fs');",
      "const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore' });",
      "fs.writeFileSync(" + JSON.stringify(pidFile) + ", String(child.pid));",
      "setInterval(() => {}, 1000);",
    ].join("\n");

    const parent = spawnSync(process.execPath, ["-e", parentSource], {
      cwd: ROOT,
      encoding: "utf8",
      timeout: 400,
      maxBuffer: 1024,
      windowsHide: true,
    });

    assert.equal(errorCode(parent.error), "ETIMEDOUT");
    grandchildPid = Number(readFileSync(pidFile, "utf8"));
    assert.ok(Number.isInteger(grandchildPid) && grandchildPid > 0);

    let descendantAlive = false;
    try {
      process.kill(grandchildPid, 0);
      descendantAlive = true;
    } catch {
      // The process was already gone, which would mean the runner cleaned the tree.
    }

    assert.equal(
      descendantAlive,
      true,
      "the direct parent timeout unexpectedly reaped a detached descendant",
    );
  } finally {
    if (grandchildPid !== null && Number.isInteger(grandchildPid) && grandchildPid > 0) {
      try {
        process.kill(-grandchildPid, "SIGKILL");
      } catch {
        try { process.kill(grandchildPid, "SIGKILL"); } catch {}
      }
    }
    rmSync(directory, { recursive: true, force: true });
  }
});

