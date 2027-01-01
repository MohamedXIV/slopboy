import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  buildPrivateSourceBundle,
  runIsolatedPrivateSourceBuild,
  verifyPrivateSourceBundle,
  PRIVATE_BUNDLE_FORMAT,
  MAX_RAW_INPUT_BYTES,
  PRIVATE_KAPLAY_IMPORT_SENTINEL,
} from '../packages/cartridge/src/isolated-builder.ts';
import { PRIVATE_SOURCE_TEMPLATE } from '../packages/cartridge/src/private-source-template.ts';

const root = resolve(import.meta.dirname, '..');

const VALID_TS_SOURCE = `
import kaplay from 'kaplay';

export default function setup(kInit: typeof kaplay, canvas: HTMLCanvasElement) {
  const runtime = kaplay;
  void runtime;
  const k = kInit({ canvas, width: 160, height: 144, global: false });
  return {
    setInput() {},
    getPlayerX() { return 0; },
    stop() { k.quit(); },
  };
}
`;

const validInput = (source = VALID_TS_SOURCE, language: 'typescript' | 'javascript' = 'typescript') => ({
  engine: PRIVATE_SOURCE_TEMPLATE.id,
  version: PRIVATE_SOURCE_TEMPLATE.version,
  language,
  source,
});

test('buildPrivateSourceBundle produces reproducible SHA-256 digests across builds and line endings', () => {
  const lf = buildPrivateSourceBundle(validInput(VALID_TS_SOURCE.replace(/\r\n/g, '\n')));
  const crlf = buildPrivateSourceBundle(validInput(VALID_TS_SOURCE.replace(/\n/g, '\r\n')));

  if (lf.status !== 'ready') throw new Error(`Expected ready, got ${lf.code}`);
  if (crlf.status !== 'ready') throw new Error(`Expected ready, got ${crlf.code}`);

  assert.equal(lf.bundle.format, PRIVATE_BUNDLE_FORMAT);
  assert.equal(lf.bundle.sourceDigest, crlf.bundle.sourceDigest);
  assert.equal(lf.bundle.bundleDigest, crlf.bundle.bundleDigest);
  assert.ok(/^[0-9a-f]{64}$/.test(lf.bundle.bundleDigest));
  assert.ok(verifyPrivateSourceBundle(lf.bundle));
  assert.ok(lf.bundle.compiledJs.includes(`from "${PRIVATE_KAPLAY_IMPORT_SENTINEL}"`));
  assert.ok(!lf.bundle.compiledJs.includes('from "kaplay"'));
});

test('verifyPrivateSourceBundle detects tampered output or digest', () => {
  const built = buildPrivateSourceBundle(validInput());
  if (built.status !== 'ready') throw new Error(`Expected ready, got ${built.code}`);

  assert.equal(verifyPrivateSourceBundle(built.bundle), true);
  const namespaceImport = buildPrivateSourceBundle(validInput(`
import * as K from 'kaplay';
export default function setup() { return K; }
`));
  if (namespaceImport.status !== 'ready') throw new Error(`Expected namespace import build, got ${namespaceImport.code}`);
  assert.ok(namespaceImport.bundle.compiledJs.includes(`from "${PRIVATE_KAPLAY_IMPORT_SENTINEL}"`));

  const reExport = buildPrivateSourceBundle(validInput(`
export { default as K } from 'kaplay';
export default function setup() { return K; }
`));
  if (reExport.status !== 'ready') throw new Error(`Expected re-export build, got ${reExport.code}`);
  assert.ok(reExport.bundle.compiledJs.includes(`from "${PRIVATE_KAPLAY_IMPORT_SENTINEL}"`));
  assert.equal(
    verifyPrivateSourceBundle({ ...built.bundle, compiledJs: built.bundle.compiledJs + '// tampered\n' }),
    false,
  );
  assert.equal(
    verifyPrivateSourceBundle({ ...built.bundle, bundleDigest: '0'.repeat(64) }),
    false,
  );
});

test('buildPrivateSourceBundle fails closed on malformed, unsafe, and oversized inputs', () => {
  // Non-object inputs fail closed via inspectPrivateSource validation contract
  for (const bad of [null, undefined, 'string', 42, []]) {
    const res = buildPrivateSourceBundle(bad);
    if (res.status !== 'failed') throw new Error('Expected malformed input to fail');
    assert.equal(res.code, 'VALIDATION_FAILED');
  }

  // Raw payload exceeding MAX_RAW_INPUT_BYTES
  const oversized = buildPrivateSourceBundle(validInput('a'.repeat(MAX_RAW_INPUT_BYTES + 1)));
  if (oversized.status !== 'failed') throw new Error('Expected oversized payload to fail');
  assert.equal(oversized.code, 'MALFORMED_INPUT');

  // Unsafe API / forbidden import
  const forbiddenImport = buildPrivateSourceBundle(
    validInput(`import fs from 'node:fs';\nexport default function setup() { return fs; }`),
  );
  if (forbiddenImport.status !== 'failed') throw new Error('Expected forbidden import to fail');
  assert.equal(forbiddenImport.code, 'VALIDATION_FAILED');

  const reservedLinkerMarker = buildPrivateSourceBundle(
    validInput(`import kaplay from 'kaplay';\nconst marker = '__SLOPBOY_KAPLAY_ENGINE_MODULE_V1__';\nexport default function setup() { return marker; }`),
  );
  if (reservedLinkerMarker.status !== 'failed') throw new Error('Expected reserved linker marker to fail');
  assert.equal(reservedLinkerMarker.code, 'VALIDATION_FAILED');

  const forbiddenFetch = buildPrivateSourceBundle(
    validInput(`export default function setup() { return fetch('https://evil.example'); }`),
  );
  if (forbiddenFetch.status !== 'failed') throw new Error('Expected fetch call to fail');
  assert.equal(forbiddenFetch.code, 'VALIDATION_FAILED');

  // HTML page rejected
  const htmlInput = buildPrivateSourceBundle(validInput('<!doctype html><script>alert(1)</script>'));
  if (htmlInput.status !== 'failed') throw new Error('Expected HTML input to fail');
  assert.equal(htmlInput.code, 'VALIDATION_FAILED');
});

test('runIsolatedPrivateSourceBuild tracks queued -> building -> ready|failed, timeout, crash and tamper checks', async () => {
  const ok = await runIsolatedPrivateSourceBuild(validInput());
  if (ok.status !== 'ready') throw new Error(`Expected ready, got ${ok.code}`);
  assert.equal(ok.state, 'ready');
  assert.deepEqual(
    ok.transitions.map(t => t.state),
    ['queued', 'building', 'ready'],
  );

  // Timeout handling
  const timedOut = await runIsolatedPrivateSourceBuild(validInput(), {
    timeoutMs: 15,
    execute: () => new Promise(() => {}),
  });
  if (timedOut.status !== 'failed') throw new Error('Expected timeout to fail');
  assert.equal(timedOut.state, 'failed');
  assert.equal(timedOut.code, 'TIMEOUT');
  assert.deepEqual(
    timedOut.transitions.map(t => t.state),
    ['queued', 'building', 'failed'],
  );

  // Crash handling
  const crashed = await runIsolatedPrivateSourceBuild(validInput(), {
    execute: () => {
      throw new Error('simulated worker crash');
    },
  });
  if (crashed.status !== 'failed') throw new Error('Expected crash to fail');
  assert.equal(crashed.state, 'failed');
  assert.equal(crashed.code, 'CRASH');
  assert.deepEqual(
    crashed.transitions.map(t => t.state),
    ['queued', 'building', 'failed'],
  );

  // Tampered bundle returned by runner must fail closed
  const tampered = await runIsolatedPrivateSourceBuild(validInput(), {
    execute: () => ({
      status: 'ready',
      bundle: {
        schemaVersion: 1,
        format: PRIVATE_BUNDLE_FORMAT,
        engine: {
          id: PRIVATE_SOURCE_TEMPLATE.id,
          version: PRIVATE_SOURCE_TEMPLATE.version,
          adapterProtocol: PRIVATE_SOURCE_TEMPLATE.adapterProtocol,
        },
        deviceProfile: PRIVATE_SOURCE_TEMPLATE.deviceProfile,
        entrypoint: 'src/game.ts',
        sourceDigest: 'a'.repeat(64),
        compiledJs: 'export default function() {}\n',
        bundleDigest: 'b'.repeat(64),
      },
    }),
  });
  if (tampered.status !== 'failed') throw new Error('Expected tampered bundle to fail');
  assert.equal(tampered.code, 'CRASH');
});

test('owner-only preview build route and manual paste endpoint share the same isolated builder contract', async () => {
  const [previewRoute, manualRoute] = await Promise.all([
    readFile(resolve(root, 'apps/web/app/api/manage/games/[gameId]/preview-build/route.ts'), 'utf8'),
    readFile(resolve(root, 'apps/web/server/private-source-request.ts'), 'utf8'),
  ]);

  // Owner-only private draft isolation in preview-build route
  assert.ok(previewRoute.includes('currentSubject()'));
  assert.ok(previewRoute.includes('!actor.emailVerified'));
  assert.ok(previewRoute.includes("g.visibility = 'private'"));
  assert.ok(previewRoute.includes("g.status = 'draft'"));
  assert.ok(previewRoute.includes("u.role <> 'system'"));
  assert.ok(previewRoute.includes('g.owner_id = $1::uuid'));
  assert.ok(previewRoute.includes('runIsolatedPrivateSourceBuild'));

  // Manual paste (#49) validates through the exact same isolated builder
  assert.ok(manualRoute.includes('buildPrivateSourceBundle'));
});
