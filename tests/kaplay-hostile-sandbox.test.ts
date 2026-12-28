import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  KaplayEngineAdapter,
  KAPLAY_SANDBOX_SCOPE,
  KAPLAY_MAX_SAVE_BYTES,
  isVettedKaplaySandboxDocument,
} from '../packages/runtime/src/kaplay-adapter.ts';
import {
  HostSession,
  createMemorySaveDriver,
  type HostAudioTone,
} from '../packages/runtime/src/host-api.ts';
import { V2_DEVICE_1000 } from '../packages/hardware/src/v2.ts';

const root = resolve(import.meta.dirname, '..');

function makeSession(
  adapter: KaplayEngineAdapter,
  opts: {
    gameId?: string;
    onFrame?: (pixels: Uint8Array) => void;
    onTone?: (tone: HostAudioTone) => void;
    onError?: (err: Error) => void;
  } = {},
) {
  const saveDriver = createMemorySaveDriver();
  const session = new HostSession({
    gameId: opts.gameId ?? '39b1f7c2-9a4d-45e8-b8c1-6204d9c3a810',
    revisionId: 'c8d9e0f1-2345-4678-9012-345678abcdef',
    hardware: V2_DEVICE_1000,
    adapter,
    saveDriver,
    onFrame: opts.onFrame,
    onTone: opts.onTone,
    onError: opts.onError,
  });
  return { session, saveDriver };
}

function sendMsg(adapter: KaplayEngineAdapter, msg: unknown) {
  (adapter as unknown as { handleSandboxMessage: (m: unknown) => void }).handleSandboxMessage(msg);
}

function getKey(adapter: KaplayEngineAdapter): string {
  return (adapter as unknown as { _sessionKey: string })._sessionKey;
}

function handshake(adapter: KaplayEngineAdapter) {
  sendMsg(adapter, { scope: KAPLAY_SANDBOX_SCOPE, type: 'boot' });
  sendMsg(adapter, {
    scope: KAPLAY_SANDBOX_SCOPE,
    type: 'ready',
    key: getKey(adapter),
    opaque: true,
    webgl: true,
    dimensions: [160, 144],
  });
}

test('vetted KAPLAY sandbox document enforces strict CSP and rejects unsafe relaxations', async () => {
  const html = await readFile(resolve(root, 'tools/kaplay-spike-document.html'), 'utf8');
  assert.equal(isVettedKaplaySandboxDocument(html), true);

  // Removing any mandatory CSP directive must fail closed
  for (const directive of [
    'Content-Security-Policy',
    "default-src 'none'",
    "connect-src 'none'",
    "frame-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
  ]) {
    assert.equal(isVettedKaplaySandboxDocument(html.replace(directive, '')), false, `Expected missing ${directive} to fail`);
  }

  // The shipped sandbox document itself must also explicitly lock down object/worker/media sources
  for (const extraDirective of ["object-src 'none'", "worker-src 'none'", "media-src 'none'"]) {
    assert.ok(html.includes(extraDirective), `Expected vetted sandbox document to include ${extraDirective}`);
  }

  // Allowing unsafe-eval must be rejected
  assert.equal(
    isVettedKaplaySandboxDocument(html.replace("script-src 'unsafe-inline' blob:", "script-src 'unsafe-inline' 'unsafe-eval' blob:")),
    false,
  );

  // Adapter source must never allow-same-origin
  const adapterSource = await readFile(resolve(root, 'packages/runtime/src/kaplay-adapter.ts'), 'utf8');
  assert.ok(adapterSource.includes("iframe.setAttribute('sandbox', 'allow-scripts')"));
  assert.ok(!adapterSource.includes('allow-same-origin'));
});

test('hostile ready spoofing (pre-boot, opaque=false, webgl=false, wrong dimensions) fails closed', async () => {
  // 1. Pre-boot ready is ignored
  {
    const adapter = new KaplayEngineAdapter();
    const { session } = makeSession(adapter);
    await session.init();
    await session.start();
    sendMsg(adapter, {
      scope: KAPLAY_SANDBOX_SCOPE,
      type: 'ready',
      key: getKey(adapter),
      opaque: true,
      webgl: true,
      dimensions: [160, 144],
    });
    assert.equal(adapter.diagnostics.opaque, false);
    assert.ok(adapter.diagnostics.rejectedMessages >= 1);
    await session.dispose();
  }

  // 2. Forged opaque=false, webgl=false, or wrong dimensions terminates immediately
  const badReadies = [
    { opaque: false, webgl: true, dimensions: [160, 144] },
    { opaque: true, webgl: false, dimensions: [160, 144] },
    { opaque: true, webgl: true, dimensions: [320, 240] },
    { opaque: true, webgl: true, dimensions: '160x144' },
  ];

  for (const payload of badReadies) {
    const errors: string[] = [];
    const adapter = new KaplayEngineAdapter();
    const { session } = makeSession(adapter, { onError: err => errors.push(err.message) });
    await session.init();
    await session.start();
    sendMsg(adapter, { scope: KAPLAY_SANDBOX_SCOPE, type: 'boot' });
    sendMsg(adapter, { scope: KAPLAY_SANDBOX_SCOPE, type: 'ready', key: getKey(adapter), ...payload });
    assert.equal(adapter.diagnostics.terminated, true);
    assert.equal(session.state, 'error');
    assert.ok(errors.some(e => e.includes('opaque origin')));
    await session.dispose();
  }
});

test('spoofed scope, wrong session key, and pre-ready frames/saves/audio are dropped without state corruption', async () => {
  const frames: Uint8Array[] = [];
  const tones: HostAudioTone[] = [];
  const adapter = new KaplayEngineAdapter({ minAudioIntervalMs: 0, minSaveIntervalMs: 0 });
  const { session } = makeSession(adapter, {
    onFrame: p => frames.push(p),
    onTone: t => tones.push(t),
  });
  await session.init();
  await session.start();

  const pixels = new Uint8Array(160 * 144).fill(1);
  // Pre-ready attacks
  sendMsg(adapter, { scope: KAPLAY_SANDBOX_SCOPE, type: 'frame', key: getKey(adapter), pixels });
  sendMsg(adapter, { scope: KAPLAY_SANDBOX_SCOPE, type: 'save', key: getKey(adapter), value: '{"hacked":true}' });
  sendMsg(adapter, { scope: KAPLAY_SANDBOX_SCOPE, type: 'audio', key: getKey(adapter), freq: 440, durationMs: 50, wave: 'square', gain: 0.2 });

  // Complete legitimate handshake
  handshake(adapter);

  // Wrong scope and wrong key attacks
  sendMsg(adapter, { scope: 'evil-scope', type: 'frame', key: getKey(adapter), pixels });
  sendMsg(adapter, { scope: KAPLAY_SANDBOX_SCOPE, type: 'frame', key: 'forged-session-key', pixels });
  sendMsg(adapter, { scope: KAPLAY_SANDBOX_SCOPE, type: 'audio', key: 'forged-session-key', freq: 440, durationMs: 50, wave: 'square', gain: 0.2 });
  sendMsg(adapter, null);
  sendMsg(adapter, 'not-an-object');

  assert.equal(frames.length, 0);
  assert.equal(tones.length, 0);
  assert.equal(session.metrics.saveOperations, 1); // Only initial boot load
  assert.ok(adapter.diagnostics.rejectedMessages >= 5);
  await session.dispose();
});

test('message flood DoS terminates hostile cartridge without affecting sibling HostSession', async () => {
  const hostileErrors: string[] = [];
  const siblingFrames: number[] = [];

  const hostileAdapter = new KaplayEngineAdapter({ maxMessagesPerSecond: 12 });
  const healthyAdapter = new KaplayEngineAdapter({ maxMessagesPerSecond: 12 });

  const { session: hostile } = makeSession(hostileAdapter, {
    gameId: '39b1f7c2-9a4d-45e8-b8c1-6204d9c3a810',
    onError: err => hostileErrors.push(err.message),
  });
  const { session: healthy } = makeSession(healthyAdapter, {
    gameId: '7a4e2c18-5f3b-4d90-a612-8b3d1e4f9c20',
    onFrame: p => siblingFrames.push(p[0]),
  });

  await hostile.init();
  await healthy.init();
  await hostile.start();
  await healthy.start();
  handshake(hostileAdapter);
  handshake(healthyAdapter);

  // Flood hostile session beyond 12 messages in 1s window
  for (let i = 0; i < 20; i++) {
    sendMsg(hostileAdapter, { scope: KAPLAY_SANDBOX_SCOPE, type: 'unknown-flood', key: getKey(hostileAdapter) });
  }

  assert.equal(hostileAdapter.diagnostics.terminated, true);
  assert.equal(hostile.state, 'error');
  assert.ok(hostileErrors.some(e => e.includes('message flood')));

  // Healthy sibling continues running and submitting frames unaffected
  const validPixels = new Uint8Array(160 * 144).fill(2);
  sendMsg(healthyAdapter, { scope: KAPLAY_SANDBOX_SCOPE, type: 'frame', key: getKey(healthyAdapter), pixels: validPixels, captureMs: 1 });
  assert.equal(healthy.state, 'running');
  assert.deepEqual(siblingFrames, [2]);

  await hostile.dispose();
  await healthy.dispose();
});

test('invalid frame flood kills hostile cartridge and host recovers cleanly with a new session', async () => {
  const errors: string[] = [];
  const adapter = new KaplayEngineAdapter({ maxInvalidFrames: 3 });
  const { session } = makeSession(adapter, { onError: err => errors.push(err.message) });
  await session.init();
  await session.start();
  handshake(adapter);

  const badPixels = new Uint8Array(160 * 144).fill(9); // Shade 9 invalid for 4-color display
  for (let i = 0; i < 3; i++) {
    sendMsg(adapter, { scope: KAPLAY_SANDBOX_SCOPE, type: 'frame', key: getKey(adapter), pixels: badPixels });
  }

  assert.equal(adapter.diagnostics.terminated, true);
  assert.equal(adapter.diagnostics.invalidFrames, 3);
  assert.ok(errors.some(e => e.includes('Invalid KAPLAY frame flood')));
  await session.dispose();

  // Host recovers cleanly with a fresh session
  const recoveredFrames: number[] = [];
  const recoveryAdapter = new KaplayEngineAdapter();
  const { session: recoverySession } = makeSession(recoveryAdapter, {
    onFrame: p => recoveredFrames.push(p[0]),
  });
  await recoverySession.init();
  await recoverySession.start();
  handshake(recoveryAdapter);
  sendMsg(recoveryAdapter, {
    scope: KAPLAY_SANDBOX_SCOPE,
    type: 'frame',
    key: getKey(recoveryAdapter),
    pixels: new Uint8Array(160 * 144).fill(3),
  });
  assert.equal(recoverySession.state, 'running');
  assert.deepEqual(recoveredFrames, [3]);
  await recoverySession.dispose();
});

test('save abuse (oversized, null byte, non-string, flood) and audio abuse are blocked safely', async () => {
  // Save abuse subtest
  {
    const errors: string[] = [];
    const adapter = new KaplayEngineAdapter({ minSaveIntervalMs: 500 });
    const { session } = makeSession(adapter, {
      onError: err => errors.push(err.message),
    });
    await session.init();
    await session.start();
    handshake(adapter);

    const key = getKey(adapter);
    sendMsg(adapter, { scope: KAPLAY_SANDBOX_SCOPE, type: 'save', key, value: 12345 });
    sendMsg(adapter, { scope: KAPLAY_SANDBOX_SCOPE, type: 'save', key, value: 'bad\0null' });
    sendMsg(adapter, { scope: KAPLAY_SANDBOX_SCOPE, type: 'save', key, value: 'x'.repeat(KAPLAY_MAX_SAVE_BYTES + 1) });
    // One valid save followed immediately by a rate-limited flood save
    sendMsg(adapter, { scope: KAPLAY_SANDBOX_SCOPE, type: 'save', key, value: '{"ok":true}' });
    sendMsg(adapter, { scope: KAPLAY_SANDBOX_SCOPE, type: 'save', key, value: '{"flood":true}' });

    assert.ok(errors.some(e => e.includes('non-string')));
    assert.ok(errors.some(e => e.includes('safety budget')));
    assert.ok(errors.some(e => e.includes('rate limit')));
    await session.dispose();
  }

  // Audio abuse subtest (isolated session; verify valid tone + rate-limit before error-state invalid tones)
  {
    const audioErrors: string[] = [];
    const tones: HostAudioTone[] = [];
    const adapter = new KaplayEngineAdapter({ minAudioIntervalMs: 500 });
    const { session } = makeSession(adapter, {
      onError: err => audioErrors.push(err.message),
      onTone: t => tones.push(t),
    });
    await session.init();
    await session.start();
    handshake(adapter);

    const key = getKey(adapter);
    // Valid tone followed immediately by a rate-limited burst
    sendMsg(adapter, { scope: KAPLAY_SANDBOX_SCOPE, type: 'audio', key, freq: 440, durationMs: 50, wave: 'square', gain: 0.2 });
    sendMsg(adapter, { scope: KAPLAY_SANDBOX_SCOPE, type: 'audio', key, freq: 880, durationMs: 50, wave: 'square', gain: 0.2 });

    // Invalid audio tones are rejected and reported as errors
    sendMsg(adapter, { scope: KAPLAY_SANDBOX_SCOPE, type: 'audio', key, freq: Number.NaN, durationMs: 50, wave: 'square', gain: 0.2 });
    sendMsg(adapter, { scope: KAPLAY_SANDBOX_SCOPE, type: 'audio', key, freq: 440, durationMs: 99999, wave: 'square', gain: 0.2 });
    sendMsg(adapter, { scope: KAPLAY_SANDBOX_SCOPE, type: 'audio', key, freq: 440, durationMs: 50, wave: 'evil', gain: 0.2 });
    sendMsg(adapter, { scope: KAPLAY_SANDBOX_SCOPE, type: 'audio', key, freq: 440, durationMs: 50, wave: 'square', gain: 5.0 });

    assert.equal(tones.length, 1);
    assert.equal(tones[0].freq, 440);
    assert.ok(audioErrors.some(e => e.includes('invalid KAPLAY audio tone')));
    await session.dispose();
  }
});

test('boot/frame watchdogs terminate hung cartridges and error reasons are sanitized', async () => {
  // Boot timeout
  {
    const errors: string[] = [];
    const adapter = new KaplayEngineAdapter({ bootTimeoutMs: 25 });
    const { session } = makeSession(adapter, { onError: err => errors.push(err.message) });
    await session.init();
    await new Promise(resolve => setTimeout(resolve, 60));
    assert.equal(adapter.diagnostics.terminated, true);
    assert.ok(errors.some(e => e.includes('initialization timeout')));
    await session.dispose();
  }

  // Frame timeout (infinite loop / stalled renderer)
  {
    const errors: string[] = [];
    const adapter = new KaplayEngineAdapter({ frameTimeoutMs: 25 });
    const { session } = makeSession(adapter, { onError: err => errors.push(err.message) });
    await session.init();
    await session.start();
    handshake(adapter);
    await new Promise(resolve => setTimeout(resolve, 60));
    assert.equal(adapter.diagnostics.terminated, true);
    assert.ok(errors.some(e => e.includes('frame timeout')));
    await session.dispose();
  }

  // Control characters and oversized sandbox error reason are sanitized
  {
    const errors: string[] = [];
    const adapter = new KaplayEngineAdapter();
    const { session } = makeSession(adapter, { onError: err => errors.push(err.message) });
    await session.init();
    await session.start();
    handshake(adapter);
    sendMsg(adapter, {
      scope: KAPLAY_SANDBOX_SCOPE,
      type: 'error',
      key: getKey(adapter),
      reason: 'boom\r\n\x1b[31mFAKE_LOG\t' + 'A'.repeat(300),
    });
    assert.equal(adapter.diagnostics.terminated, true);
    assert.equal(errors.length, 1);
    assert.ok(errors[0].length <= 160);
    assert.equal(/[\u0000-\u001f\u007f]/.test(errors[0]), false);
    await session.dispose();
  }
});
