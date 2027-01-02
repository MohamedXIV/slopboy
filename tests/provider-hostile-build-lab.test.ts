import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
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
    return { ...[truncated]