/**
 * Deterministic, zero-execution builder for private single-file AI game drafts (#32).
 *
 * Security invariants:
 * - Never evaluates or executes creator code during validation or transpilation.
 * - Enforces pinned KAPLAY template allowlist and AST diagnostics before AND after transpile.
 * - Normalizes line endings and produces reproducible SHA-256 digests across builds.
 * - Tracks explicit queued -> building -> ready|failed build lifecycle with timeout/crash/malformed guards.
 */
import { createHash } from 'node:crypto';
import ts from 'typescript';
import { ENGINE_REGISTRY } from './engine-registry.ts';
import { scanSourceDiagnostics } from './agent-templates.ts';
import { inspectPrivateSource } from './private-source.ts';

export const PRIVATE_BUNDLE_FORMAT = 'slopboy-private-bundle-v1' as const;
export const MAX_COMPILED_BUNDLE_BYTES = 128 * 1024;
export const MAX_RAW_INPUT_BYTES = 256 * 1024;
export const DEFAULT_BUILD_TIMEOUT_MS = 4000;

/** Rewritten only from validated static KAPLAY import declarations. */
export const PRIVATE_KAPLAY_IMPORT_SENTINEL = '__SLOPBOY_KAPLAY_ENGINE_MODULE_V1__';

function linkApprovedKaplayImports(compiledJs: string): string {
  const sourceFile = ts.createSourceFile('dist/game.js', compiledJs, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);
  const transformed = ts.transform(sourceFile, [context => {
    const factory = context.factory;
    const visit = (node: ts.Node): ts.VisitResult<ts.Node> => {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && node.moduleSpecifier.text === 'kaplay') {
        return factory.updateImportDeclaration(node, node.modifiers, node.importClause,
          factory.createStringLiteral(PRIVATE_KAPLAY_IMPORT_SENTINEL), node.attributes);
      }
      if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier) &&
          node.moduleSpecifier.text === 'kaplay') {
        return factory.updateExportDeclaration(node, node.modifiers, node.isTypeOnly, node.exportClause,
          factory.createStringLiteral(PRIVATE_KAPLAY_IMPORT_SENTINEL), node.attributes);
      }
      return ts.visitEachChild(node, visit, context);
    };
    return root => ts.visitNode(root, visit) as ts.SourceFile;
  }]);
  try {
    return ts.createPrinter({newLine: ts.NewLineKind.LineFeed}).printFile(transformed.transformed[0] as ts.SourceFile).trim() + '\n';
  } finally {
    transformed.dispose();
  }
}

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

export type BuildJobState = 'queued' | 'building' | 'ready' | 'failed';

export interface BuildJobTransition {
  readonly state: BuildJobState;
  readonly at: number;
}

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

export type IsolatedBuildJobResult = PrivateSourceBuildResult & {
  readonly state: 'ready' | 'failed';
  readonly transitions: readonly BuildJobTransition[];
  readonly durationMs: number;
};

export interface IsolatedBuildOptions {
  readonly timeoutMs?: number;
  readonly execute?: (input: unknown) => Promise<PrivateSourceBuildResult> | PrivateSourceBuildResult;
}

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
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    const rawSource = (input as Record<string, unknown>).source;
    if (typeof rawSource === 'string' && Buffer.byteLength(rawSource, 'utf8') > MAX_RAW_INPUT_BYTES) {
      return {
        status: 'failed',
        code: 'MALFORMED_INPUT',
        diagnostics: [{ message: `Raw source payload exceeded ${MAX_RAW_INPUT_BYTES} bytes.` }],
      };
    }
  }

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

  const transpiledJs = transpiled.outputText.replace(/\r\n?/g, '\n').trim() + '\n';
  if (Buffer.byteLength(transpiledJs, 'utf8') > MAX_COMPILED_BUNDLE_BYTES) {
    return {
      status: 'failed',
      code: 'OUTPUT_LIMIT',
      diagnostics: [{ message: `Compiled bundle exceeded ${MAX_COMPILED_BUNDLE_BYTES} bytes.` }],
    };
  }

  // Defense-in-depth: re-scan transpiled JavaScript against KAPLAY security rules.
  const postScanErrors = scanSourceDiagnostics(transpiledJs, ENGINE_REGISTRY.kaplay, 'dist/game.js')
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

  // Resolve approved KAPLAY imports at preview time to the pinned engine blob URL.
  const compiledJs = linkApprovedKaplayImports(transpiledJs);
  if (Buffer.byteLength(compiledJs, 'utf8') > MAX_COMPILED_BUNDLE_BYTES) {
    return { status: 'failed', code: 'OUTPUT_LIMIT',
      diagnostics: [{ message: `Linked compiled bundle exceeded ${MAX_COMPILED_BUNDLE_BYTES} bytes.` }] };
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

/**
 * Runs a bounded private-source build with explicit queued -> building -> ready|failed
 * lifecycle states, timeout enforcement, crash isolation, and fail-closed digest verification.
 */
export async function runIsolatedPrivateSourceBuild(
  input: unknown,
  options: IsolatedBuildOptions = {},
): Promise<IsolatedBuildJobResult> {
  const startedAt = Date.now();
  const transitions: BuildJobTransition[] = [{ state: 'queued', at: startedAt }];
  const timeoutMs =
    typeof options.timeoutMs === 'number' && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_BUILD_TIMEOUT_MS;
  const runner = options.execute ?? buildPrivateSourceBundle;

  await Promise.resolve();
  transitions.push({ state: 'building', at: Date.now() });

  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const timedOut = Symbol('BUILD_TIMEOUT');
    const outcome = await Promise.race<PrivateSourceBuildResult | typeof timedOut>([
      Promise.resolve().then(() => runner(input)),
      new Promise<typeof timedOut>(resolve => {
        timer = setTimeout(() => resolve(timedOut), timeoutMs);
      }),
    ]);

    if (outcome === timedOut) {
      const endedAt = Date.now();
      transitions.push({ state: 'failed', at: endedAt });
      return {
        status: 'failed',
        state: 'failed',
        code: 'TIMEOUT',
        diagnostics: [{ message: `Isolated build timed out after ${timeoutMs}ms.` }],
        transitions,
        durationMs: endedAt - startedAt,
      };
    }

    if (outcome.status === 'ready') {
      if (!verifyPrivateSourceBundle(outcome.bundle)) {
        const endedAt = Date.now();
        transitions.push({ state: 'failed', at: endedAt });
        return {
          status: 'failed',
          state: 'failed',
          code: 'CRASH',
          diagnostics: [{ message: 'Compiled bundle integrity check failed.' }],
          transitions,
          durationMs: endedAt - startedAt,
        };
      }
      const endedAt = Date.now();
      transitions.push({ state: 'ready', at: endedAt });
      return {
        ...outcome,
        state: 'ready',
        transitions,
        durationMs: endedAt - startedAt,
      };
    }

    const endedAt = Date.now();
    transitions.push({ state: 'failed', at: endedAt });
    return {
      ...outcome,
      state: 'failed',
      transitions,
      durationMs: endedAt - startedAt,
    };
  } catch {
    const endedAt = Date.now();
    transitions.push({ state: 'failed', at: endedAt });
    return {
      status: 'failed',
      state: 'failed',
      code: 'CRASH',
      diagnostics: [{ message: 'Isolated build worker crashed unexpectedly.' }],
      transitions,
      durationMs: endedAt - startedAt,
    };
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}
