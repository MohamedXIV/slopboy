import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPrivateSourceBuildHandler,
  getWorkerEnvironment,
} from '../functions/private-source-build/index.mjs';

const TOKEN = 'private-source-build-test-token';
const request = (options: {
  method?: string;
  body?: string;
  authorization?: string;
  contentType?: string;
} = {}) => new Request('https://builder.example.test/', {
  method: options.method ?? 'POST',
  headers: {
    ...(options.authorization ? {authorization: options.authorization} : {}),
    ...(options.contentType ? {'content-type': options.contentType} : {'content-type': 'application/json'}),
  },
  ...(options.method === 'GET' || options.method === 'HEAD' ? {} : {body: options.body ?? JSON.stringify({
    engine: 'kaplay', version: '3001.0.19', language: 'typescript', source: 'export default function game() {}',
  })}),
});

const auth = {authorization: `Bearer ${TOKEN}`};

test('private build Function rejects unauthenticated requests before admitting a worker', async () => {
  let runs = 0;
  const handler = createPrivateSourceBuildHandler({
    env: {PRIVATE_SOURCE_BUILD_TOKEN: TOKEN},
    runWorker: async () => {
      runs += 1;
      return {status: 'ready'};
    },
  });

  const response = await handler.fetch(request());
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), {error: 'UNAUTHORIZED'});
  assert.equal(runs, 0);
});

test('private build Function accepts only POST JSON requests', async () => {
  const handler = createPrivateSourceBuildHandler({
    env: {PRIVATE_SOURCE_BUILD_TOKEN: TOKEN},
    runWorker: async () => ({status: 'ready'}),
  });

  assert.equal((await handler.fetch(request({method: 'GET', ...auth}))).status, 405);
  assert.equal((await handler.fetch(request({contentType: 'text/plain', ...auth}))).status, 415);
});

test('private build Function rejects malformed and oversized requests before starting a worker', async () => {
  let runs = 0;
  const handler = createPrivateSourceBuildHandler({
    env: {PRIVATE_SOURCE_BUILD_TOKEN: TOKEN},
    runWorker: async () => {
      runs += 1;
      return {status: 'ready'};
    },
  });

  const invalid = await handler.fetch(request({body: '{invalid', ...auth}));
  assert.equal(invalid.status, 400);

  const oversized = await handler.fetch(request({
    ...auth,
    body: JSON.stringify({
      engine: 'kaplay', version: '3001.0.19', language: 'typescript', source: 'x'.repeat(65_537),
    }),
  }));
  assert.equal(oversized.status, 413);
  assert.equal(runs, 0);
});

test('private build Function caps active compiler workers per isolate', async () => {
  let started = 0;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const handler = createPrivateSourceBuildHandler({
    env: {PRIVATE_SOURCE_BUILD_TOKEN: TOKEN},
    runWorker: async () => {
      started += 1;
      await gate;
      return {status: 'ready', state: 'ready', transitions: [], durationMs: 1};
    },
  });

  const admitted = Array.from({length: 4}, () => handler.fetch(request(auth)));
  const allStarted = await Promise.race([
    (async () => {
      while (started < 4) await new Promise(resolve => setImmediate(resolve));
      return true;
    })(),
    new Promise<boolean>(resolve => setTimeout(() => resolve(false), 50)),
  ]);
  assert.equal(allStarted, true, 'all four admitted workers should start before the concurrency assertion');

  const rejected = await handler.fetch(request(auth));
  assert.equal(rejected.status, 429);
  assert.equal(started, 4);

  release();
  const responses = await Promise.all(admitted);
  assert.ok(responses.every(response => response.status === 200));
});

test('private build Function gives the child process an explicit environment allowlist', () => {
  const env = getWorkerEnvironment('/tmp/neon-private-build');
  assert.deepEqual(Object.keys(env).sort(), ['HOME', 'LANG', 'PATH', 'TMPDIR']);
  assert.equal(env.HOME, '/tmp/neon-private-build');
  assert.equal(env.TMPDIR, '/tmp/neon-private-build');
  assert.equal(env.PATH, '/usr/bin:/bin');
  assert.equal(env.LANG, 'C.UTF-8');
  assert.equal('DATABASE_URL' in env, false);
  assert.equal('DATABASE_URL_UNPOOLED' in env, false);
  assert.equal('PRIVATE_SOURCE_BUILD_TOKEN' in env, false);
});

test('private build Function maps a bounded worker timeout to HTTP 504', async () => {
  const handler = createPrivateSourceBuildHandler({
    env: {PRIVATE_SOURCE_BUILD_TOKEN: TOKEN},
    runWorker: async () => ({
      status: 'failed',
      state: 'failed',
      code: 'TIMEOUT',
      diagnostics: [{message: 'Build worker exceeded its wall-clock limit.'}],
      transitions: [{state: 'queued', at: 1}, {state: 'building', at: 1}, {state: 'failed', at: 2}],
      durationMs: 12_000,
    }),
  });

  const response = await handler.fetch(request(auth));
  assert.equal(response.status, 504);
  const body = await response.json() as {status: string; code: string};
  assert.equal(body.status, 'failed');
  assert.equal(body.code, 'TIMEOUT');
});
