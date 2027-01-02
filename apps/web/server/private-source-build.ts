import {PRIVATE_SOURCE_TEMPLATE} from '@slopboy/cartridge/private-source-template';
import {createHash} from 'node:crypto';
import {
  runIsolatedPrivateSourceBuild,
  verifyPrivateSourceBundle,
  type BuildDiagnostic,
  type BuildFailureCode,
  type BuildJobTransition,
  type IsolatedBuildJobResult,
  type PrivateSourceBundle,
} from '@slopboy/cartridge/isolated-builder';

const MAX_SOURCE_BYTES = 65_536;
const MAX_RESPONSE_BYTES = 192 * 1024;
const DEFAULT_TIMEOUT_MS = 15_000;
const ALLOWED_FAILURE_CODES = new Set<BuildFailureCode>([
  'VALIDATION_FAILED',
  'TRANSPILE_FAILED',
  'OUTPUT_LIMIT',
  'MALFORMED_INPUT',
  'TIMEOUT',
  'CRASH',
]);

export type PrivateSourceBuildProviderErrorCode =
  | 'UNAVAILABLE'
  | 'BUSY'
  | 'INVALID_INPUT'
  | 'INVALID_RESPONSE';

export class PrivateSourceBuildProviderError extends Error {
  readonly code: PrivateSourceBuildProviderErrorCode;
  readonly status: number;
  readonly retryAfterSeconds?: number;

  constructor(
    code: PrivateSourceBuildProviderErrorCode,
    status: number,
    message: string,
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'PrivateSourceBuildProviderError';
    this.code = code;
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export interface PrivateSourceBuildInput {
  readonly engine: string;
  readonly version: string;
  readonly language: 'typescript' | 'javascript';
  readonly source: string;
}

export interface PrivateSourceBuildOptions {
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
}

interface ProviderConfig {
  readonly url: string;
  readonly token: string;
}

function providerError(
  code: PrivateSourceBuildProviderErrorCode,
  status: number,
  message: string,
  retryAfterSeconds?: number,
): PrivateSourceBuildProviderError {
  return new PrivateSourceBuildProviderError(code, status, message, retryAfterSeconds);
}

function readProviderConfig(
  env: Readonly<Record<string, string | undefined>>,
): ProviderConfig | null {
  const rawUrl = env.PRIVATE_SOURCE_BUILD_URL?.trim() ?? '';
  const token = env.PRIVATE_SOURCE_BUILD_TOKEN?.trim() ?? '';

  if (!rawUrl && !token) {
    if (env.NODE_ENV === 'production') {
      throw providerError(
        'UNAVAILABLE',
        503,
        'Private source build provider is not configured.',
      );
    }
    return null;
  }

  if (!rawUrl || !token) {
    throw providerError(
      'UNAVAILABLE',
      503,
      'Private source build provider configuration is incomplete.',
    );
  }

  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw providerError('UNAVAILABLE', 503, 'Private source build provider URL is invalid.');
  }

  if (
    url.protocol !== 'https:' ||
    url.username !== '' ||
    url.password !== '' ||
    url.search !== '' ||
    url.hash !== ''
  ) {
    throw providerError(
      'UNAVAILABLE',
      503,
      'Private source build provider URL must be a plain HTTPS URL.',
    );
  }

  return {url: url.href, token};
}

function validateBuildInput(value: unknown): PrivateSourceBuildInput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw providerError('INVALID_INPUT', 400, 'Private source build input is invalid.');
  }
  const input = value as Record<string, unknown>;
  if (
    Object.keys(input).some(key => !['engine', 'version', 'language', 'source'].includes(key)) ||
    input.engine !== PRIVATE_SOURCE_TEMPLATE.id ||
    input.version !== PRIVATE_SOURCE_TEMPLATE.version ||
    (input.language !== 'typescript' && input.language !== 'javascript') ||
    typeof input.source !== 'string' ||
    input.source.length === 0 ||
    Buffer.byteLength(input.source, 'utf8') > MAX_SOURCE_BYTES
  ) {
    throw providerError('INVALID_INPUT', 400, 'Private source build input is invalid or too large.');
  }

  return {
    engine: input.engine,
    version: input.version,
    language: input.language,
    source: input.source,
  };
}

async function readBoundedResponse(response: Response): Promise<Uint8Array> {
  const length = response.headers.get('content-length');
  if (length !== null) {
    const declared = Number(length);
    if (!Number.isFinite(declared) || declared < 0 || declared > MAX_RESPONSE_BYTES) {
      throw providerError('INVALID_RESPONSE', 502, 'Private source build provider response was too large.');
    }
  }

  if (!response.body) {
    throw providerError('INVALID_RESPONSE', 502, 'Private source build provider response was empty.');
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel('provider response limit exceeded').catch(() => undefined);
        throw providerError('INVALID_RESPONSE', 502, 'Private source build provider response was too large.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

function normalizeBuildResult(value: unknown, input: PrivateSourceBuildInput): IsolatedBuildJobResult | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const result = value as Record<string, unknown>;
  if (result.status !== 'ready' && result.status !== 'failed') return null;
  if (result.state !== result.status) return null;
  if (typeof result.durationMs !== 'number' || !Number.isFinite(result.durationMs) || result.durationMs < 0) {
    return null;
  }
  if (!Array.isArray(result.transitions) || result.transitions.length < 2 || result.transitions.length > 3) {
    return null;
  }

  const transitions: BuildJobTransition[] = [];
  for (const item of result.transitions) {
    if (!item || typeof item !== 'object') return null;
    const transition = item as Record<string, unknown>;
    if (
      !['queued', 'building', 'ready', 'failed'].includes(String(transition.state)) ||
      typeof transition.at !== 'number' ||
      !Number.isFinite(transition.at)
    ) {
      return null;
    }
    transitions.push({
      state: transition.state as BuildJobTransition['state'],
      at: transition.at,
    });
  }
  if (transitions[0]?.state !== 'queued' || transitions.at(-1)?.state !== result.status) return null;

  if (result.status === 'ready') {
    if (!result.bundle || typeof result.bundle !== 'object' || Array.isArray(result.bundle)) return null;
    const bundle = result.bundle as PrivateSourceBundle;
    const expectedSourceDigest = createHash('sha256')
      .update(input.source.replace(/\\r\\n?/g, '\\n'), 'utf8')
      .digest('hex');
    if (
      !verifyPrivateSourceBundle(bundle) ||
      bundle.sourceDigest !== expectedSourceDigest ||
      bundle.engine.id !== input.engine ||
      bundle.engine.version !== input.version ||
      bundle.engine.adapterProtocol !== PRIVATE_SOURCE_TEMPLATE.adapterProtocol ||
      bundle.deviceProfile !== PRIVATE_SOURCE_TEMPLATE.deviceProfile ||
      bundle.entrypoint !== (input.language === 'typescript' ? 'src/game.ts' : 'src/game.js')
    ) return null;
    return {
      status: 'ready',
      state: 'ready',
      bundle,
      transitions,
      durationMs: result.durationMs,
    };
  }

  if (typeof result.code !== 'string' || !ALLOWED_FAILURE_CODES.has(result.code as BuildFailureCode)) {
    return null;
  }

  const diagnostics: BuildDiagnostic[] = Array.isArray(result.diagnostics)
    ? result.diagnostics.slice(0, 20).map(item => {
        const candidate = item && typeof item === 'object'
          ? item as Record<string, unknown>
          : {};
        return {
          message: typeof candidate.message === 'string' ? candidate.message.slice(0, 240) : 'Build failed.',
          ...(typeof candidate.line === 'number' && Number.isInteger(candidate.line) && candidate.line > 0
            ? {line: candidate.line}
            : {}),
          ...(typeof candidate.column === 'number' && Number.isInteger(candidate.column) && candidate.column > 0
            ? {column: candidate.column}
            : {}),
        } satisfies BuildDiagnostic;
      })
    : [];

  return {
    status: 'failed',
    state: 'failed',
    code: result.code as BuildFailureCode,
    diagnostics,
    transitions,
    durationMs: result.durationMs,
  };
}

function expectedHttpStatus(result: IsolatedBuildJobResult): number {
  if (result.status === 'ready') return 200;
  switch (result.code) {
    case 'TIMEOUT': return 504;
    case 'CRASH': return 500;
    case 'MALFORMED_INPUT': return 400;
    default: return 422;
  }
}

function retryAfterSeconds(response: Response): number | undefined {
  const raw = response.headers.get('retry-after');
  if (!raw || !/^\d+$/.test(raw)) return undefined;
  const seconds = Number(raw);
  return Number.isSafeInteger(seconds) ? Math.min(Math.max(seconds, 1), 60) : undefined;
}

export async function runPrivateSourceBuild(
  value: unknown,
  options: PrivateSourceBuildOptions = {},
): Promise<IsolatedBuildJobResult> {
  const input = validateBuildInput(value);
  const env = options.env ?? process.env;
  const config = readProviderConfig(env);

  // The old local builder remains a developer-only fallback. Production never silently
  // compiles player source inside the Next.js application process.
  if (!config) return runIsolatedPrivateSourceBuild(input);

  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  try {
    let response: Response;
    try {
      response = await fetchImpl(config.url, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${config.token}`,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify(input),
        redirect: 'error',
        cache: 'no-store',
        signal: controller.signal,
      });
    } catch {
      throw providerError('UNAVAILABLE', 503, 'Private source build provider could not be reached.');
    }

    if (response.status === 429) {
      throw providerError(
        'BUSY',
        429,
        'Private source build provider is busy. Retry shortly.',
        retryAfterSeconds(response),
      );
    }
    if (response.status === 401 || response.status === 403 || response.status === 503) {
      throw providerError('UNAVAILABLE', 503, 'Private source build provider rejected the request.');
    }
    if (response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
      throw providerError('INVALID_RESPONSE', 502, 'Private source build provider returned an invalid response.');
    }

    let parsed: unknown;
    try {
      const bytes = await readBoundedResponse(response);
      parsed = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes));
    } catch (error) {
      if (error instanceof PrivateSourceBuildProviderError) throw error;
      throw providerError('INVALID_RESPONSE', 502, 'Private source build provider returned invalid JSON.');
    }

    const result = normalizeBuildResult(parsed, input);
    if (!result || response.status !== expectedHttpStatus(result)) {
      throw providerError('INVALID_RESPONSE', 502, 'Private source build provider returned an unverifiable build result.');
    }
    return result;
  } catch (error) {
    if (error instanceof PrivateSourceBuildProviderError) throw error;
    throw providerError('UNAVAILABLE', 503, 'Private source build provider request failed.');
  } finally {
    clearTimeout(timer);
  }
}
