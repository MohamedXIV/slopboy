import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPrivateSourceBundle,
} from '../packages/cartridge/src/isolated-builder.ts';
import {PRIVATE_SOURCE_TEMPLATE} from '../packages/cartridge/src/private-source-template.ts';
import {
  PrivateSourceBuildProviderError,
  runPrivateSourceBuild,
} from '../apps/web/server/private-source-build.ts';

const INPUT = {
  engine: PRIVATE_SOURCE_TEMPLATE.id,
  version: PRIVATE_SOURCE_TEMPLATE.version,
  language: 'typescript' as const,
  source: `
import kaplay from 'kaplay';
export default function setup(kInit: typeof kaplay, canvas: HTMLCanvasElement) {
  const k = kInit({canvas, width: 160, height: 144, global: false});
  return {stop() { k.quit(); }};
}
`,
};

function readyResult() {
  const built = buildPrivateSourceBundle(INPUT);
  if (built.status !== 'ready') throw new Error(`Expected a test bundle, got ${built.code}`);
  return {
    status: 'ready',
    state: 'ready',
    bundle: built.bundle,
    transitions: [
      {state: 'queued', at: 1},
      {state: 'building', at: 2},
      {state: 'ready', at: 3},
    ],
    durationMs: 2,
  };
}

const productionEnv = {
  NODE_ENV: 'production',
  PRIVATE_SOURCE_BUILD_URL: 'https://private-build.example.test/',
  PRIVATE_SOURCE_BUILD_TOKEN: 'a-test-server-token-that-is-not-used-outside-this-test',
};

test('private source provider uses the existing local builder only outside production when unconfigured', async () => {
  const result = await runPrivateSourceBuild(INPUT, {
    env: {NODE_ENV: 'development'},
  });
  assert.equal(result.status, 'ready');
});

test('private source provider fails closed in production when both settings are missing', async () => {
  await assert.rejects(
    runPrivateSourceBuild(INPUT, {env: {NODE_ENV: 'production'}}),
    (error: unknown) => error instanceof PrivateSourceBuildProviderError &&
      error.code === 'UNAVAILABLE' && error.status === 503,
  );
});

test('private source provider rejects partially configured settings in every environment', async () => {
  await assert.rejects(
    runPrivateSourceBuild(INPUT, {
      env: {NODE_ENV: 'development', PRIVATE_SOURCE_BUILD_URL: productionEnv.PRIVATE_SOURCE_BUILD_URL},
    }),
    (error: unknown) => error instanceof PrivateSourceBuildProviderError && error.code === 'UNAVAILABLE',
  );
});

test('private source provider sends only compiler input over HTTPS with the server bearer token', async () => {
  let requestedUrl = '';
  let requestInit: RequestInit | undefined;
  const resultPayload = readyResult();
  const fetchImpl: typeof fetch = async (input, init) => {
    requestedUrl = String(input);
    requestInit = init;
    return Response.json(resultPayload, {status: 200});
  };

  const result = await runPrivateSourceBuild(INPUT, {
    env: productionEnv,
    fetchImpl,
  });

  assert.equal(result.status, 'ready');
  assert.equal(requestedUrl, productionEnv.PRIVATE_SOURCE_BUILD_URL);
  assert.equal(requestInit?.method, 'POST');
  assert.equal(requestInit?.redirect, 'error');
  assert.equal(new Headers(requestInit?.headers).get('authorization'),
    `Bearer ${productionEnv.PRIVATE_SOURCE_BUILD_TOKEN}`);
  assert.equal(new Headers(requestInit?.headers).get('content-type'), 'application/json');
  const payload = JSON.parse(String(requestInit?.body));
  assert.deepEqual(Object.keys(payload).sort(), ['engine', 'language', 'source', 'version']);
  assert.deepEqual(payload, INPUT);
});

test('private source provider rejects a remote bundle whose deterministic digest was changed', async () => {
  const payload = readyResult();
  const resultPayload = {
    ...payload,
    bundle: {...payload.bundle, bundleDigest: '0'.repeat(64)},
  };
  const fetchImpl: typeof fetch = async () => Response.json(resultPayload, {status: 200});

  await assert.rejects(
    runPrivateSourceBuild(INPUT, {env: productionEnv, fetchImpl}),
    (error: unknown) => error instanceof PrivateSourceBuildProviderError &&
      error.code === 'INVALID_RESPONSE' && error.status === 502,
  );
});

test('private source provider rejects a valid bundle compiled from a different source', async () => {
  const differentSource = {...INPUT, source: INPUT.source + '\n// a different submitted source'};
  const differentBuild = buildPrivateSourceBundle(differentSource);
  if (differentBuild.status !== 'ready') throw new Error('Expected alternate test bundle to be valid');
  const payload = {...readyResult(), bundle: differentBuild.bundle};
  const fetchImpl: typeof fetch = async () => Response.json(payload, {status: 200});

  await assert.rejects(
    runPrivateSourceBuild(INPUT, {env: productionEnv, fetchImpl}),
    (error: unknown) => error instanceof PrivateSourceBuildProviderError &&
      error.code === 'INVALID_RESPONSE' && error.status === 502,
  );
});

test('private source provider maps isolate admission responses to a bounded retryable error', async () => {
  const fetchImpl: typeof fetch = async () => new Response(
    JSON.stringify({error: 'BUILDER_BUSY'}),
    {status: 429, headers: {'retry-after': '1', 'content-type': 'application/json'}},
  );

  await assert.rejects(
    runPrivateSourceBuild(INPUT, {env: productionEnv, fetchImpl}),
    (error: unknown) => error instanceof PrivateSourceBuildProviderError &&
      error.code === 'BUSY' && error.status === 429 && error.retryAfterSeconds === 1,
  );
});

test('private source provider bounds the response body before parsing JSON', async () => {
  const fetchImpl: typeof fetch = async () => new Response('x'.repeat(200 * 1024), {
    status: 200,
    headers: {'content-type': 'application/json'},
  });

  await assert.rejects(
    runPrivateSourceBuild(INPUT, {env: productionEnv, fetchImpl}),
    (error: unknown) => error instanceof PrivateSourceBuildProviderError &&
      error.code === 'INVALID_RESPONSE',
  );
});

test('private source provider converts transport failures to a sanitized unavailable error', async () => {
  const fetchImpl: typeof fetch = async () => {
    throw new Error('secret-token-and-player-source-must-not-escape');
  };

  await assert.rejects(
    runPrivateSourceBuild(INPUT, {env: productionEnv, fetchImpl}),
    (error: unknown) => error instanceof PrivateSourceBuildProviderError &&
      error.code === 'UNAVAILABLE' &&
      !error.message.includes('secret-token') &&
      !error.message.includes(INPUT.source),
  );
});
