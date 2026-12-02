/**
 * Isolated child-process supervisor for reproducible private source builds (#32).
 *
 * Runs static validation + TypeScript transpilation in a disposable child process with:
 * - `env: {}` (no database URLs, auth secrets, or host credentials exposed)
 * - Strict wall-clock timeout (`SIGKILL`)
 * - Strict stdout output byte cap (`SIGKILL`)
 * - Deterministic SHA-256 digest verification on the resulting bundle
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import {
  verifyPrivateSourceBundle,
  type BuildDiagnostic,
  type BuildFailureCode,
  type PrivateSourceBuildResult,
  type PrivateSourceBundle,
} from '../packages/cartridge/src/isolated-builder.ts';

const CHILD_SCRIPT = resolve(import.meta.dirname, 'isolated-source-build-child.ts');
const DEFAULT_TIMEOUT_MS = 5000;
const MAX_OUTPUT_BYTES = 192 * 1024;

export interface IsolatedBuildOptions {
  readonly timeoutMs?: number;
  readonly maxOutputBytes?: number;
}

export type SupervisedBuildResult =
  | {
      readonly status: 'ready';
      readonly bundle: PrivateSourceBundle;
      readonly bytes: Buffer;
      readonly sha256: string;
    }
  | {
      readonly status: 'failed';
      readonly code: BuildFailureCode;
      readonly diagnostics: readonly BuildDiagnostic[];
    };

export function runIsolatedSourceBuild(
  input: unknown,
  options: IsolatedBuildOptions = {},
): Promise<SupervisedBuildResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxOutputBytes = options.maxOutputBytes ?? MAX_OUTPUT_BYTES;

  let payload: string;
  try {
    payload = JSON.stringify(input ?? null);
  } catch {
    return Promise.resolve({
      status: 'failed',
      code: 'MALFORMED_INPUT',
      diagnostics: [{ message: 'Build input could not be serialized to JSON.' }],
    });
  }

  return new Promise(resolveResult => {
    const child = spawn(process.execPath, ['--experimental-strip-types', CHILD_SCRIPT], {
      env: {},
      stdio: ['pipe', 'pipe', 'ignore'],
    });

    const chunks: Buffer[] = [];
    let size = 0;
    let forcedFailure: BuildFailureCode | undefined;

    const killWith = (code: BuildFailureCode) => {
      forcedFailure ??= code;
      child.kill('SIGKILL');
    };

    const timer = setTimeout(() => killWith('TIMEOUT'), timeoutMs);

    child.on('error', () => {
      forcedFailure ??= 'CRASH';
    });

    child.stdout.on('data', (chunk: Buffer) => {
      if (forcedFailure) return;
      size += chunk.length;
      if (size > maxOutputBytes) killWith('OUTPUT_LIMIT');
      else chunks.push(chunk);
    });

    child.on('close', exitCode => {
      clearTimeout(timer);
      if (forcedFailure) {
        resolveResult({
          status: 'failed',
          code: forcedFailure,
          diagnostics: [{ message: `Isolated build terminated: ${forcedFailure}` }],
        });
        return;
      }
      if (exitCode !== 0 || size === 0) {
        resolveResult({
          status: 'failed',
          code: 'CRASH',
          diagnostics: [{ message: 'Isolated build worker exited unexpectedly.' }],
        });
        return;
      }

      const bytes = Buffer.concat(chunks, size);
      let parsed: PrivateSourceBuildResult;
      try {
        parsed = JSON.parse(bytes.toString('utf8')) as PrivateSourceBuildResult;
      } catch {
        resolveResult({
          status: 'failed',
          code: 'CRASH',
          diagnostics: [{ message: 'Isolated build worker returned invalid output.' }],
        });
        return;
      }

      if (parsed.status !== 'ready') {
        resolveResult({
          status: 'failed',
          code: parsed.code,
          diagnostics: parsed.diagnostics ?? [],
        });
        return;
      }

      if (!verifyPrivateSourceBundle(parsed.bundle)) {
        resolveResult({
          status: 'failed',
          code: 'CRASH',
          diagnostics: [{ message: 'Isolated build bundle digest verification failed.' }],
        });
        return;
      }

      resolveResult({
        status: 'ready',
        bundle: parsed.bundle,
        bytes,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      });
    });

    child.stdin.on('error', () => {
      // Child may terminate early on timeout/overflow before consuming stdin.
    });
    child.stdin.end(payload, 'utf8');
  });
}
