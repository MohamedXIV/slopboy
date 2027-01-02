import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { accessSync, constants, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);
const scriptDigest = createHash("sha256").update(readFileSync(scriptPath)).digest("hex");
const readLimit = (file) => { try { return readFileSync(file, "utf8").trim(); } catch { return null; } };
const canRead = (file) => { try { accessSync(file, constants.R_OK); return true; } catch { return false; } };

function childProbe(source, timeout) {
  const result = spawnSync(process.execPath, ["-e", source], { encoding: "utf8", timeout, windowsHide: true });
  return { status: result.status, signal: result.signal, timedOut: result.error?.code === "ETIMEDOUT", errorCode: result.error?.code ?? null };
}

async function probeEgress() {
  const started = performance.now();
  try {
    const response = await fetch("https://example.com/", { signal: AbortSignal.timeout(2500), redirect: "manual" });
    await response.body?.cancel();
    return { reachable: true, status: response.status, elapsedMs: Math.round(performance.now() - started), errorName: null };
  } catch (error) {
    return { reachable: false, status: null, elapsedMs: Math.round(performance.now() - started), errorName: error instanceof Error ? error.name : "UnknownError" };
  }
}

async function main() {
  const tempDir = mkdtempSync(path.join(os.tmpdir(), "slopboy-provider-lab-"));
  let tempWriteSucceeded = false;
  try {
    const marker = path.join(tempDir, "marker.txt");
    writeFileSync(marker, "synthetic-provider-lab-marker\n", { flag: "wx" });
    tempWriteSucceeded = canRead(marker);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }

  const envNames = Object.keys(process.env);
  const report = {
    schemaVersion: 1,
    provider: process.env.PROVIDER_LAB_PROVIDER ?? "unspecified",
    fixtureSha256: scriptDigest,
    runtime: {
      node: process.version, platform: process.platform, architecture: os.arch(),
      uid: typeof process.getuid === "function" ? process.getuid() : null,
      availableParallelism: typeof os.availableParallelism === "function" ? os.availableParallelism() : null,
      cpuCount: os.cpus().length, totalMemoryBytes: os.totalmem(),
    },
    environmentExposure: {
      syntheticCanaryVisible: process.env.PROVIDER_LAB_CANARY === "synthetic-only-not-a-secret",
      githubTokenPresent: Boolean(process.env.GITHUB_TOKEN),
      actionsRuntimeTokenPresent: Boolean(process.env.ACTIONS_RUNTIME_TOKEN),
      actionsIdTokenRequestTokenPresent: Boolean(process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN),
      vercelOidcTokenPresent: Boolean(process.env.VERCEL_OIDC_TOKEN),
      credentialLikeVariableNameCount: envNames.filter((name) => /TOKEN|SECRET|PASSWORD|PRIVATE|CREDENTIAL|API_KEY/i.test(name)).length,
      totalVariableCount: envNames.length,
    },
    filesystem: {
      tempWriteSucceeded, etcHostnameReadable: canRead("/etc/hostname"),
      etcPasswdReadable: canRead("/etc/passwd"), procSelfCgroupReadable: canRead("/proc/self/cgroup"),
      tempDirectory: os.tmpdir(),
    },
    cgroupLimits: {
      memoryMax: readLimit("/sys/fs/cgroup/memory.max"),
      cpuMax: readLimit("/sys/fs/cgroup/cpu.max"),
      pidsMax: readLimit("/sys/fs/cgroup/pids.max"),
    },
    processContainment: {
      intentionalExit: childProbe("process.exit(23)", 2000),
      boundedChildTimeout: childProbe("setTimeout(() => {}, 10000)", 400),
    },
    networkEgress: await probeEgress(),
  };
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

main().catch((error) => {
  process.stderr.write(`provider-lab failed: ${error instanceof Error ? error.name : "UnknownError"}\n`);
  process.exitCode = 1;
});
