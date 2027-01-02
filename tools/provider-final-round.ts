import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PRIVATE_SOURCE_TEMPLATE } from "../packages/cartridge/src/private-source-template.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SLOT = Number(process.env.PROVIDER_LAB_SLOT ?? 0);
const PROVIDER = process.env.PROVIDER_LAB_PROVIDER ?? "unspecified";
const WORKERS = 4;
const SOURCE = [
  'import kaplay from "kaplay";',
  "export default function setup(kInit: typeof kaplay, canvas: HTMLCanvasElement) {",
  "  const k = kInit({ canvas, width: 160, height: 144, global: false });",
  "  return { stop() { k.quit(); } };",
  "}",
].join("\n");

function readLimit(file: string): string | null {
  try { return readFileSync(file, "utf8").trim(); } catch { return null; }
}

function runChild(args: string[], input?: string, timeoutMs = 30000): Promise<{ stdout: string; stderr: string; elapsedMs: number }> {
  return new Promise((resolve, reject) => {
    const started = performance.now();
    const child = spawn(process.execPath, args, {
      cwd: ROOT,
      env: {
        PATH: process.env.PATH ?? "",
        HOME: process.env.HOME ?? os.tmpdir(),
        TMPDIR: os.tmpdir(),
        LANG: "C.UTF-8",
      },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve({ stdout, stderr, elapsedMs: performance.now() - started });
    };
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish(new Error("worker timeout"));
    }, timeoutMs);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => { stdout += chunk; });
    child.stderr.on("data", (chunk: string) => { stderr += chunk; });
    child.on("error", (error) => finish(error));
    child.on("close", (code) => {
      if (code !== 0) finish(new Error("worker exit " + code + ": " + stderr.slice(-1200)));
      else finish();
    });
    child.stdin.end(input ?? "");
  });
}

async function cpuWorker() {
  const code = [
    'const { createHash } = require("node:crypto");',
    'const { performance } = require("node:perf_hooks");',
    "const start = performance.now();",
    "const before = process.cpuUsage();",
    'let digest = "slopboy-final-capacity-round";',
    "for (let i = 0; i < 100000; i++) digest = createHash('sha256').update(digest + ':' + i).digest('hex');",
    "const cpu = process.cpuUsage(before);",
    "process.stdout.write(JSON.stringify({ wallMs: performance.now() - start, cpuMicros: cpu.user + cpu.system, digest }));",
  ].join("\n");
  const result = await runChild(["-e", code], undefined, 30000);
  return JSON.parse(result.stdout) as { wallMs: number; cpuMicros: number; digest: string };
}

async function memoryWorker() {
  const code = [
    'const { performance } = require("node:perf_hooks");',
    "(async () => {",
    "  const started = performance.now();",
    "  const bytes = 256 * 1024 * 1024;",
    "  const buffer = Buffer.allocUnsafe(bytes);",
    "  for (let i = 0; i < bytes; i += 4096) buffer[i] = (i >>> 12) & 255;",
    "  const memory = process.memoryUsage();",
    "  await new Promise(resolve => setTimeout(resolve, 350));",
    "  process.stdout.write(JSON.stringify({ allocatedBytes: bytes, rssBytes: memory.rss, externalBytes: memory.external, holdMs: performance.now() - started }));",
    "  buffer[0] = 1;",
    "})().catch(() => { process.exitCode = 1; });",
  ].join("\n");
  const result = await runChild(["-e", code], undefined, 30000);
  return JSON.parse(result.stdout) as { allocatedBytes: number; rssBytes: number; externalBytes: number; holdMs: number };
}

async function buildWorker() {
  const input = JSON.stringify({
    engine: PRIVATE_SOURCE_TEMPLATE.id,
    version: PRIVATE_SOURCE_TEMPLATE.version,
    language: "typescript",
    source: SOURCE,
  });
  const result = await runChild([
    "--experimental-strip-types",
    "--max-old-space-size=192",
    "tools/provider-hostile-build-worker.ts",
  ], input, 30000);
  const report = JSON.parse(result.stdout) as {
    status: string; state: string; bundleDigest: string | null;
    sourceDigest: string | null; elapsedMs: number; rssBytes: number; code: string | null;
  };
  if (report.status !== "ready" || report.state !== "ready" || !report.bundleDigest) {
    throw new Error("build did not reach ready");
  }
  return { ...report, hostWallMs: result.elapsedMs };
}

function cacheContractProbe() {
  const canonicalKey = (input: Record<string, string>) => createHash("sha256").update(JSON.stringify([
    input.ownerId, input.sourceDigest, input.engineTemplateVersion, input.compilerVersion,
    input.workerArtifactDigest, input.buildProtocolVersion,
  ])).digest("hex");
  const cache = new Map<string, { bundleDigest: string }>();
  const inFlight = new Map<string, Promise<{ status: string; verified?: boolean; bundleDigest?: string }>>();
  let cacheLookups = 0;
  let producerCalls = 0;
  const identityA = {
    ownerId: "owner-A",
    sourceDigest: "a".repeat(64),
    engineTemplateVersion: "kaplay-template-v1",
    compilerVersion: "typescript-5.9.3",
    workerArtifactDigest: "b".repeat(64),
    buildProtocolVersion: "private-build-v1",
  };
  const identityB = { ...identityA, ownerId: "owner-B" };

  const getOrBuild = async (
    identity: typeof identityA,
    authorized: boolean,
    build: () => Promise<{ status: string; verified?: boolean; bundleDigest?: string }>,
  ) => {
    if (!authorized) throw new Error("FORBIDDEN");
    cacheLookups++;
    const key = canonicalKey(identity);
    const hit = cache.get(key);
    if (hit) return { status: "ready", cacheHit: true, bundleDigest: hit.bundleDigest };
    const flight = inFlight.get(key);
    if (flight) return { ...await flight, cacheHit: false, deduplicated: true };
    const pending = build().then(result => {
      if (result.status === "ready" && result.verified === true && result.bundleDigest) {
        cache.set(key, { bundleDigest: result.bundleDigest });
      }
      return result;
    }).finally(() => { inFlight.delete(key); });
    inFlight.set(key, pending);
    return { ...await pending, cacheHit: false, deduplicated: false };
  };

  const producer = async (status = "ready") => {
    producerCalls++;
    await new Promise(resolve => setTimeout(resolve, 25));
    return status === "ready"
      ? { status, verified: true, bundleDigest: "c".repeat(64) }
      : { status: "failed", verified: false };
  };

  return (async () => {
    const beforeDenied = cacheLookups;
    let denied = false;
    try { await getOrBuild(identityA, false, () => producer()); }
    catch (error) { denied = error instanceof Error && error.message === "FORBIDDEN"; }
    const authorizationBeforeLookup = denied && cacheLookups === beforeDenied;

    const firstA = await getOrBuild(identityA, true, () => producer());
    const cacheHitA = await getOrBuild(identityA, true, () => producer());
    const beforeOwnerB = producerCalls;
    const ownerB = await getOrBuild(identityB, true, () => producer());

    const failureIdentity = { ...identityA, sourceDigest: "d".repeat(64) };
    await getOrBuild(failureIdentity, true, () => producer("failed"));
    await getOrBuild(failureIdentity, true, () => producer("failed"));

    const dedupeIdentity = { ...identityA, sourceDigest: "e".repeat(64) };
    const beforeDedupe = producerCalls;
    await Promise.all(Array.from({ length: 8 }, () => getOrBuild(dedupeIdentity, true, () => producer())));
    const dedupeCalls = producerCalls - beforeDedupe;

    const versionFields = ["engineTemplateVersion", "compilerVersion", "workerArtifactDigest", "buildProtocolVersion"] as const;
    const versionInvalidation = versionFields.every(field =>
      canonicalKey(identityA) !== canonicalKey({ ...identityA, [field]: identityA[field] + "-next" }),
    );
    return {
      authorizationBeforeLookup,
      ownerScopedIdenticalSource: canonicalKey(identityA) !== canonicalKey(identityB) && producerCalls >= beforeOwnerB + 1 && ownerB.status === "ready",
      successfulVerifiedOnlyCache: firstA.status === "ready" && cacheHitA.cacheHit === true &&
        !cache.has(canonicalKey(failureIdentity)),
      sameKeyInflightDeduplication: dedupeCalls === 1,
      versionFieldsInvalidateKey: versionInvalidation,
      cacheHits: [...cache.keys()].length,
      producerCalls,
      scope: "reference-model-only-not-production",
    };
  })();
}

async function admissionContractProbe() {
  const globalLimit = 4;
  const perOwnerLimit = 2;
  const activeByOwner = new Map<string, number>();
  const peakByOwner = new Map<string, number>();
  const queue: Array<{ owner: string; resolve: () => void }> = [];
  let active = 0;
  let peakGlobal = 0;
  const pump = () => {
    while (active < globalLimit) {
      const index = queue.findIndex(item => (activeByOwner.get(item.owner) ?? 0) < perOwnerLimit);
      if (index < 0) return;
      const [item] = queue.splice(index, 1);
      active++;
      const count = (activeByOwner.get(item.owner) ?? 0) + 1;
      activeByOwner.set(item.owner, count);
      peakByOwner.set(item.owner, Math.max(peakByOwner.get(item.owner) ?? 0, count));
      peakGlobal = Math.max(peakGlobal, active);
      setTimeout(() => {
        active--;
        activeByOwner.set(item.owner, (activeByOwner.get(item.owner) ?? 1) - 1);
        item.resolve();
        pump();
      }, 25);
    }
  };
  const jobs = Array.from({ length: 12 }, (_, index) => new Promise<void>(resolve => {
    queue.push({ owner: index % 2 === 0 ? "owner-A" : "owner-B", resolve });
  }));
  pump();
  await Promise.all(jobs);
  return {
    globalLimitRespected: peakGlobal <= globalLimit,
    perOwnerLimitRespected: [...peakByOwner.values()].every(value => value <= perOwnerLimit),
    peakGlobal,
    peakByOwner: Object.fromEntries(peakByOwner),
    scope: "reference-model-only-not-production",
  };
}

async function main() {
  const cpuStarted = performance.now();
  const cpu = await Promise.all(Array.from({ length: WORKERS }, () => cpuWorker()));
  const cpuWallMs = performance.now() - cpuStarted;

  const memoryStarted = performance.now();
  const memory = await Promise.all(Array.from({ length: WORKERS }, () => memoryWorker()));
  const memoryWallMs = performance.now() - memoryStarted;

  const buildStarted = performance.now();
  const builds = await Promise.all(Array.from({ length: WORKERS }, () => buildWorker()));
  const buildWallMs = performance.now() - buildStarted;

  const cache = await cacheContractProbe();
  const admission = await admissionContractProbe();
  const digests = [...new Set(builds.map(item => item.bundleDigest))];
  const checks = {
    allBuildsReady: builds.length === WORKERS && builds.every(item => item.status === "ready"),
    deterministicBuildDigest: digests.length === 1,
    cacheContractPassed: cache.authorizationBeforeLookup && cache.ownerScopedIdenticalSource &&
      cache.successfulVerifiedOnlyCache && cache.sameKeyInflightDeduplication && cache.versionFieldsInvalidateKey,
    admissionContractPassed: admission.globalLimitRespected && admission.perOwnerLimitRespected,
  };
  if (Object.values(checks).some(value => value !== true)) throw new Error("final round contract failed");

  const report = {
    schemaVersion: 1,
    provider: PROVIDER,
    slot: SLOT,
    runtime: process.version,
    platform: process.platform,
    architecture: os.arch(),
    availableParallelism: typeof os.availableParallelism === "function" ? os.availableParallelism() : null,
    hostMemoryBytes: os.totalmem(),
    cgroup: {
      memoryMax: readLimit("/sys/fs/cgroup/memory.max"),
      cpuMax: readLimit("/sys/fs/cgroup/cpu.max"),
      pidsMax: readLimit("/sys/fs/cgroup/pids.max"),
    },
    parallelWorkersPerSlot: WORKERS,
    cpu: {
      wallMs: Math.round(cpuWallMs * 100) / 100,
      aggregateCpuMs: Math.round(cpu.reduce((sum, item) => sum + item.cpuMicros, 0) / 1000),
      perWorkerWallMs: cpu.map(item => Math.round(item.wallMs * 100) / 100),
    },
    memory: {
      wallMs: Math.round(memoryWallMs * 100) / 100,
      allocatedBytes: memory.reduce((sum, item) => sum + item.allocatedBytes, 0),
      observedRssTotalBytes: memory.reduce((sum, item) => sum + item.rssBytes, 0),
      peakWorkerRssBytes: Math.max(...memory.map(item => item.rssBytes)),
    },
    builds: {
      count: builds.length,
      wallMs: Math.round(buildWallMs * 100) / 100,
      averageWorkerMs: Math.round(builds.reduce((sum, item) => sum + item.elapsedMs, 0) / builds.length * 100) / 100,
      peakWorkerRssBytes: Math.max(...builds.map(item => item.rssBytes)),
      bundleDigest: digests[0],
    },
    cacheContract: cache,
    admissionContract: admission,
    checks,
    sourceExecution: "not-performed",
    playerDataUsed: false,
    secretsPassedToChildren: false,
  };
  process.stdout.write("PROVIDER_FINAL_ROUND_RESULT=" + JSON.stringify(report) + "\n");
}

main().catch(error => {
  process.stderr.write("provider final round failed: " + (error instanceof Error ? error.message : "UnknownError") + "\n");
  process.exitCode = 1;
});

