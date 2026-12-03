/**
 * Deterministic, zero-execution builder for private single-file AI game drafts (#32).
 *
 * Security invariants:
 * - Never evaluates or executes creator code during validation or transpilation.
 * - Enforces pinned KAPLAY template allowlist and AST diagnostics before AND after transpile.
 * - Normalizes line endings and produces reproducible SHA-256 digests across builds.
 */
import { createHash } from 'node:crypto';
import ts from 'typescript';
import { ENGINE_REGISTRY } from './engine-registry.ts';
import { scanSourceDiagnostics } from './agent-templates.ts';
import { inspectPrivateSource } from './private-source.ts';

export const PRIVATE_BUNDLE_FORMAT = 'slopboy-private-bundle-v1' as const;
export const MAX_COMPILED_BUNDLE_BYTES = 128 * 1024;

export interface BuildDiagnostic {
  readonly message: string;
  readonly line?: number;
  readonly column?: number;
}

export type BuildFailureCode =
  | 'VALIDATION_FAILED'
  | 'TRANSPILE_FAILED'
  | 'OUTPUT_LIMIT'
  | 'MALFORMED_INPUT'
  | 'TIMEOUT'
  | 'CRASH';

export interface PrivateSourceBundle {
  readonly schemaVersion: 1;
  readonly format: typeof PRIVATE_BUNDLE_FORMAT;
  readonly engine: {
    readonly id: string;
    readonly version: string;
    readonly adapterProtocol: number;
  };
  readonly deviceProfile: string;
  readonly entrypoint: string;
  readonly sourceDigest: string;
  readonly compiledJs: string;
  readonly bundleDigest: string;
}

export type PrivateSourceBuildResult =
  | { readonly status: 'ready'; readonly bundle: PrivateSourceBundle }
  | { readonly status: 'failed'; readonly code: BuildFailureCode; readonly diagnostics: readonly BuildDiagnostic[] };

function sha256Hex(parts: readonly string[]): string {
  const hash = createHash('sha256');
  for (const part of parts) hash.update(part);
  return hash.digest('hex');
}

function computeBundleDigest(bundle: Omit<PrivateSourceBundle, 'bundleDigest'>): string {
  // Explicit field ordering guarantees identical digests independent of object construction order.
  const canonical = JSON.stringify({
    schemaVersion: bundle.schemaVersion,
    format: bundle.format,
    engine: {
      id: bundle.engine.id,
      version: bundle.engine.version,
      adapterProtocol: bundle.engine.adapterProtocol,
    },
    deviceProfile: bundle.deviceProfile,
    entrypoint: bundle.entrypoint,
    sourceDigest: bundle.sourceDigest,
    compiledJs: bundle.compiledJs,
  });
  return sha256Hex([PRIVATE_BUNDLE_FORMAT + '\0', canonical]);
}

export function verifyPrivateSourceBundle(bundle: PrivateSourceBundle): boolean {
  if (!bundle || bundle.format !== PRIVATE_BUNDLE_FORMAT || bundle.schemaVersion !== 1) return false;
  if (!/^[0-9a-f]{64}$/.test(bundle.bundleDigest) || !/^[0-9a-f]{64}$/.test(bundle.sourceDigest)) return false;
  const { bundleDigest, ...rest } = bundle;
  return computeBundleDigest(rest) === bundleDigest;
}

export function buildPrivateSourceBundle(input: unknown): PrivateSourceBuildResult {
  const inspected = inspectPrivateSource(input);
  if (!inspected.ok) {
    return {
      status: 'failed',
      code: 'VALIDATION_FAILED',
      diagnostics: inspected.diagnostics,
    };
  }

  const normalizedSource = inspected.source.replace(/\r\n?/g, '\n');
  const sourceDigest = sha256Hex([normalizedSource]);

  const transpiled = ts.transpileModule(normalizedSource, {
    fileName: inspected.manifest.entrypoint,
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      removeComments: true,
      newLine: ts.NewLineKind.LineFeed,
      isolatedModules: true,
    },
  });

  const tsErrors = (transpiled.diagnostics ?? []).filter(
    d => d.category === ts.DiagnosticCategory.Error,
  );
  if (tsErrors.length > 0) {
    return {
      status: 'failed',
      code: 'TRANSPILE_FAILED',
      diagnostics: tsErrors.slice(0, 20).map(d => ({
        message: ts.flattenDiagnosticMessageText(d.messageText, ' '),
      })),
    };
  }

  const compiledJs = transpiled.outputText.replace(/\r\n?/g, '\n').trim() + '\n';
  if (Buffer.byteLength(compiledJs, 'utf8') > MAX_COMPILED_BUNDLE_BYTES) {
    return {
      status: 'failed',
      code: 'OUTPUT_LIMIT',
      diagnostics: [{ message: `Compiled bundle exceeded ${MAX_COMPILED_BUNDLE_BYTES} bytes.` }],
    };
  }

  // Defense-in-depth: re-scan transpiled JavaScript against KAPLAY security rules.
  const postScanErrors = scanSourceDiagnostics(compiledJs, ENGINE_REGISTRY.kaplay, 'dist/game.js')
    .filter(item => item.severity === 'error')
    .slice(0, 20);
  if (postScanErrors.length > 0) {
    return {
      status: 'failed',
      code: 'VALIDATION_FAILED',
      diagnostics: postScanErrors.map(item => ({
        message: item.suggestedFix ?? 'Transpiled output contained disallowed syntax.',
        line: item.line,
        column: item.column,
      })),
    };
  }

  const baseBundle: Omit<PrivateSourceBundle, 'bundleDigest'> = {
    schemaVersion: 1,
    format: PRIVATE_BUNDLE_FORMAT,
    engine: {
      id: inspected.manifest.engine.id,
      version: inspected.manifest.engine.version,
      adapterProtocol: inspected.manifest.engine.adapterProtocol,
    },
    deviceProfile: inspected.manifest.deviceProfile,
    entrypoint: inspected.manifest.entrypoint,
    sourceDigest,
    compiledJs,
  };

  return {
    status: 'ready',
    bundle: {
      ...baseBundle,
      bundleDigest: computeBundleDigest(baseBundle),
    },
  };
}
