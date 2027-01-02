import {spawn} from 'node:child_process';
import {timingSafeEqual} from 'node:crypto';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

export const PRIVATE_SOURCE_BUILD_LIMITS = Object.freeze({
  maxBodyBytes: 72 * 1024,
  maxSourceBytes: 65_536,
  maxOutputBytes: 192 * 1024,
  maxActiveWorkers: 4,
  hardTimeoutMs: 12_000,
  builderTimeoutMs: 4_000,
});

const ENGINE = 'kaplay';
const ENGINE_VERSION = '3001.0.19';
const ROOT = dirname(fileURLToPath(import.meta.url));
const WORKER_PATH = join(ROOT, 'worker.cjs');

function json(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...extraHeaders,
    },
  });
}

function isAuthorized(request, token) {
  if (typeof token !== 'string' || token.length === 0) return false;
  const suppliedHeader = request.headers.get('authorization') ?? '';
  const supplied = Buffer.from(suppliedHeader, 'utf8');
  const expected = Buffer.from(`Bearer ${token}`, 'utf8');
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export function getWorkerEnvironment(directory) {
  return Object.freeze({
    PATH: '/usr/bin:/bin',
    HOME: directory,
    TMPDIR: directory,
    LANG: 'C.UTF-8',
  });
}

async function readBoundedBody(request, maxBytes) {
  const lengthHeader = request.headers.get('content-length');
  if (lengthHeader !== null) {
    const declared = Number(lengthHeader);
    if (!Number.isFinite(declared) || declared < 0) return {ok: false, reason: 'INVALID_LENGTH'};
    if (declared > maxBytes) return {ok: false, reason: 'TOO_LARGE'};
  }

  if (!request.body) return {ok: false, reason: 'EMPTY'};
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel('request body limit exceeded').catch(() => undefined);
        return {ok: false, reason: 'TOO_LARGE'};
      }
      chunks.push(Buffer.from(value));
    }
  } catch {
    return {ok: false, reason: 'READ_FAILED'};
  } finally {
    reader.releaseLock();
  }

  if (total === 0) return {ok: false, reason: 'EMPTY'};
  return {ok: true, bytes: Buffer.concat(chunks, total)};
}

function validBuildInput(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const input = value;
  if (Object.keys(input).some(key => !['engine', 'version', 'language', 'source'].includes(key))) return false;
  if (input.engine !== ENGINE || input.version !== ENGINE_VERSION) return false;
  if (input.language !== 'typescript' && input.language !== 'javascript') return false;
  if (typeof input.source !== 'string' || input.source.length === 0) return false;
  return Buffer.byteLength(input.source, 'utf8') <= PRIVATE_SOURCE_BUILD_LIMITS.maxSourceBytes;
}

function sanitizeResult(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const result = value;
  if (result.status !== 'ready' && result.status !== 'failed') return null;
  if (result.state !== result.status) return null;
  if (!Array.isArray(result.transitions) || result.transitions.length > 4) return null;
  if (typeof result.durationMs !== 'number' || !Number.isFinite(result.durationMs) || result.durationMs < 0) return null;

  const transitions = result.transitions.map(transition => {
    if (!transition || typeof transition !== 'object') return null;
    if (!['queued', 'building', 'ready', 'failed'].includes(transition.state)) return null;
    if (typeof transition.at !== 'number' || !Number.isFinite(transition.at)) return null;
    return {state: transition.state, at: transition.at};
  });
  if (transitions.some(transition => transition === null)) return null;

  if (result.status === 'ready') {
    if (!result.bundle || typeof result.bundle !== 'object' || Array.isArray(result.bundle)) return null;
    return {
      status: 'ready',
      state: 'ready',
      transitions,
      durationMs: result.durationMs,
      bundle: result.bundle,
    };
  }

  const allowedCodes = [
    'VALIDATION_FAILED',
    'TRANSPILE_FAILED',
    'OUTPUT_LIMIT',
    'MALFORMED_INPUT',
    'TIMEOUT',
    'CRASH',
  ];
  if (!allowedCodes.includes(result.code)) return null;
  const diagnostics = Array.isArray(result.diagnostics)
    ? result.diagnostics.slice(0, 20).map(item => {
        const message = item && typeof item === 'object' && typeof item.message === 'string'
          ? item.message.slice(0, 240)
          : 'Build failed.';
        const diagnostic = {message};
        if (Number.isInteger(item?.line) && item.line > 0) diagnostic.line = item.line;
        if (Number.isInteger(item?.column) && item.column > 0) diagnostic.column = item.column;
        return diagnostic;
      })
    : [];
  return {
    status: 'failed',
    state: 'failed',
    code: result.code,
    diagnostics,
    transitions,
    durationMs: result.durationMs,
  };
}

function runBuildWorker(input) {
  return new Promise(resolve => {
    let temporaryDirectory;
    try {
      temporaryDirectory = mkdtempSync(join(tmpdir(), 'slopboy-private-build-'));
    } catch {
      resolve({
        status: 'failed',
        state: 'failed',
        code: 'CRASH',
        diagnostics: [{message: 'Build worker could not be started.'}],
        transitions: [{state: 'queued', at: Date.now()}, {state: 'failed', at: Date.now()}],
        durationMs: 0,
      });
      return;
    }

    const started = Date.now();
    const transitions = [{state: 'queued', at: started}, {state: 'building', at: started}];
    let child;
    try {
      child = spawn(process.execPath, [WORKER_PATH], {
        cwd: ROOT,
        env: getWorkerEnvironment(temporaryDirectory),
        stdio: ['pipe', 'pipe', 'ignore'],
        windowsHide: true,
      });
    } catch {
      rmSync(temporaryDirectory, {recursive: true, force: true});
      resolve({
        status: 'failed',
        state: 'failed',
        code: 'CRASH',
        diagnostics: [{message: 'Build worker could not be started.'}],
        transitions: [...transitions, {state: 'failed', at: Date.now()}],
        durationMs: Date.now() - started,
      });
      return;
    }

    const chunks = [];
    let outputBytes = 0;
    let forcedFailure;
    let settled = false;
    const finish = result => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      rmSync(temporaryDirectory, {recursive: true, force: true});
      resolve(result);
    };
    const terminate = code => {
      if (forcedFailure || settled) return;
      forcedFailure = code;
      child.kill('SIGKILL');
    };

    const timer = setTimeout(() => terminate('TIMEOUT'), PRIVATE_SOURCE_BUILD_LIMITS.hardTimeoutMs);

    child.on('error', () => {
      forcedFailure ??= 'CRASH';
    });
    child.stdout.on('data', chunk => {
      if (settled || forcedFailure) return;
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      outputBytes += bytes.length;
      if (outputBytes > PRIVATE_SOURCE_BUILD_LIMITS.maxOutputBytes) {
        terminate('OUTPUT_LIMIT');
        return;
      }
      chunks.push(bytes);
    });
    child.stdin.on('error', () => {
      // The worker may exit early after malformed input or a process-level failure.
    });
    child.on('close', exitCode => {
      const ended = Date.now();
      if (forcedFailure) {
        const code = forcedFailure;
        finish({
          status: 'failed',
          state: 'failed',
          code,
          diagnostics: [{message: code === 'TIMEOUT'
            ? 'Build worker exceeded its wall-clock limit.'
            : code === 'OUTPUT_LIMIT'
              ? 'Build worker output exceeded its limit.'
              : 'Build worker was terminated.'}],
          transitions: [...transitions, {state: 'failed', at: ended}],
          durationMs: ended - started,
        });
        return;
      }
      if (exitCode !== 0 || outputBytes === 0) {
        finish({
          status: 'failed',
          state: 'failed',
          code: 'CRASH',
          diagnostics: [{message: 'Build worker exited unexpectedly.'}],
          transitions: [...transitions, {state: 'failed', at: ended}],
          durationMs: ended - started,
        });
        return;
      }

      let parsed;
      try {
        parsed = JSON.parse(Buffer.concat(chunks, outputBytes).toString('utf8'));
      } catch {
        parsed = null;
      }
      const result = sanitizeResult(parsed);
      if (!result) {
        finish({
          status: 'failed',
          state: 'failed',
          code: 'CRASH',
          diagnostics: [{message: 'Build worker returned an invalid result.'}],
          transitions: [...transitions, {state: 'failed', at: ended}],
          durationMs: ended - started,
        });
        return;
      }
      finish(result);
    });

    child.stdin.end(JSON.stringify(input), 'utf8');
  });
}

function responseStatus(result) {
  if (result.status === 'ready') return 200;
  switch (result.code) {
    case 'TIMEOUT': return 504;
    case 'CRASH': return 500;
    case 'MALFORMED_INPUT': return 400;
    default: return 422;
  }
}

export function createPrivateSourceBuildHandler(options = {}) {
  const env = options.env ?? process.env;
  const executeWorker = options.runWorker ?? runBuildWorker;
  let activeWorkers = 0;

  return {
    async fetch(request) {
      if (request.method !== 'POST') return json({error: 'METHOD_NOT_ALLOWED'}, 405, {allow: 'POST'});

      const token = env.PRIVATE_SOURCE_BUILD_TOKEN;
      if (typeof token !== 'string' || token.length === 0) {
        return json({error: 'FUNCTION_NOT_CONFIGURED'}, 503);
      }
      if (!isAuthorized(request, token)) return json({error: 'UNAUTHORIZED'}, 401);

      const contentType = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
      if (contentType !== 'application/json') return json({error: 'EXPECTED_JSON'}, 415);
      if (activeWorkers >= PRIVATE_SOURCE_BUILD_LIMITS.maxActiveWorkers) {
        return json({error: 'BUILDER_BUSY'}, 429, {'retry-after': '1'});
      }

      const body = await readBoundedBody(request, PRIVATE_SOURCE_BUILD_LIMITS.maxBodyBytes);
      if (!body.ok) {
        return json({error: body.reason === 'TOO_LARGE' ? 'BODY_TOO_LARGE' : 'INVALID_BODY'},
          body.reason === 'TOO_LARGE' ? 413 : 400);
      }

      let input;
      try {
        input = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(body.bytes));
      } catch {
        return json({error: 'INVALID_JSON'}, 400);
      }
      if (!validBuildInput(input)) {
        const sourceBytes = input && typeof input === 'object' && typeof input.source === 'string'
          ? Buffer.byteLength(input.source, 'utf8')
          : 0;
        if (sourceBytes > PRIVATE_SOURCE_BUILD_LIMITS.maxSourceBytes) {
          return json({error: 'SOURCE_TOO_LARGE'}, 413);
        }
        return json({error: 'INVALID_INPUT'}, 400);
      }

      activeWorkers += 1;
      try {
        let result;
        try {
          result = await executeWorker(input);
        } catch {
          result = null;
        }
        const safeResult = sanitizeResult(result);
        if (!safeResult) {
          return json({
            status: 'failed',
            state: 'failed',
            code: 'CRASH',
            diagnostics: [{message: 'Build worker returned an invalid result.'}],
            transitions: [{state: 'queued', at: Date.now()}, {state: 'failed', at: Date.now()}],
            durationMs: 0,
          }, 500);
        }
        return json(safeResult, responseStatus(safeResult));
      } finally {
        activeWorkers -= 1;
      }
    },
  };
}

const handler = createPrivateSourceBuildHandler();
export default handler;
