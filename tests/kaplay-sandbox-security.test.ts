import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KaplayEngineAdapter,
  KAPLAY_MAX_SAVE_BYTES,
  KAPLAY_SANDBOX_SCOPE,
  isVettedKaplaySandboxDocument,
} from '../packages/runtime/src/kaplay-adapter.ts';
import type { HostBridge, InputName } from '../packages/runtime/src/host-api.ts';

function createMockBridge() {
  const frames: Uint8Array[] = [];
  const saves: Array<string | null> = [];
  const errors: string[] = [];

  const bridge: HostBridge = {
    display: {
      width: 160,
      height: 144,
      indexedColors: 4,
      submitFrame(pixels: Uint8Array) {
        frames.push(pixels);
      },
    },
    save: {
      async load() {
        return null;
      },
      async save(val: string | null) {
        saves.push(val);
      },
      async erase() {
        saves.push(null);
      },
    },
    diagnostics: {
      engineId: 'kaplay',
      engineVersion: '3001.0.19',
      gameId: '39b1f7c2-9a4d-45e8-b8c1-6204d9c3a810',
      revisionId: 'c8d9e0f1-2345-4678-9012-345678abcdef',
      reportError(err: Error | string) {
        errors.push(String(err));
      },
      reportMetric() {},
    },
    getInput: () => new Set<InputName>(),
    isDown: () => false,
    isPressed: () => false,
  };

  return { bridge, frames, saves, errors };
}

test('CSP verifier rejects sandbox documents missing fail-closed directives', () => {
  const safeDoc = `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'"></head><body></body></html>`;
  assert.equal(isVettedKaplaySandboxDocument(safeDoc), true);

  assert.equal(isVettedKaplaySandboxDocument('<html><body>no csp</body></html>'), false);
  assert.equal(
    isVettedKaplaySandboxDocument(safeDoc.replace("connect-src 'none'", "connect-src 'self'")),
    false,
  );
  assert.equal(
    isVettedKaplaySandboxDocument(safeDoc.replace("default-src 'none'", "default-src *")),
    false,
  );
});

test('boot watchdog terminates hung KAPLAY cartridge that never completes ready handshake', async () => {
  const { bridge, errors } = createMockBridge();
  const adapter = new KaplayEngineAdapter({ bootTimeoutMs: 35 });
  await adapter.init(bridge);

  await new Promise(resolve => setTimeout(resolve, 75));

  assert.equal(adapter.diagnostics.terminated, true);
  assert.ok(errors.some(e => e.includes('initialization timeout')));
  adapter.dispose();
});

test('frame watchdog terminates stalled cartridge while running, and pause suspends watchdog', async () => {
  const { bridge, errors } = createMockBridge();
  const adapter = new KaplayEngineAdapter({ frameTimeoutMs: 40 });
  await adapter.init(bridge);

  // Start and immediately pause — paused games must never be killed by the watchdog.
  adapter.start();
  adapter.pause();
  await new Promise(resolve => setTimeout(resolve, 75));
  assert.equal(adapter.diagnostics.terminated, false);
  assert.equal(errors.length, 0);

  // Resume without delivering frames — watchdog must terminate cleanly.
  adapter.resume();
  await new Promise(resolve => setTimeout(resolve, 75));
  assert.equal(adapter.diagnostics.terminated, true);
  assert.ok(errors.some(e => e.includes('frame timeout')));
  adapter.dispose();
});

test('spoofed ready handshake and wrong session keys are rejected fail-closed', async () => {
  const { bridge, frames, errors } = createMockBridge();
  const adapter = new KaplayEngineAdapter();
  await adapter.init(bridge);
  adapter.start();

  // Wrong session key must be silently ignored (never accepted or state-mutating).
  (adapter as any).handleSandboxMessage({
    scope: KAPLAY_SANDBOX_SCOPE,
    type: 'frame',
    key: 'forged-key',
    pixels: new Uint8Array(160 * 144),
  });
  assert.equal(frames.length, 0);
  assert.equal(adapter.diagnostics.terminated, false);

  // Valid boot + key with opaque: false must terminate immediately.
  const realKey = (adapter as any)._sessionKey;
  (adapter as any).handleSandboxMessage({ scope: KAPLAY_SANDBOX_SCOPE, type: 'boot' });
  (adapter as any).handleSandboxMessage({
    scope: KAPLAY_SANDBOX_SCOPE,
    type: 'ready',
    key: realKey,
    opaque: false,
    webgl: true,
    dimensions: [160, 144],
  });
  assert.equal(adapter.diagnostics.terminated, true);
  assert.ok(errors.some(e => e.includes('opaque origin')));

  // Post-termination frames must never reach the host display.
  (adapter as any).handleSandboxMessage({
    scope: KAPLAY_SANDBOX_SCOPE,
    type: 'frame',
    key: realKey,
    pixels: new Uint8Array(160 * 144),
  });
  assert.equal(frames.length, 0);
  adapter.dispose();
});

test('consecutive invalid frames trigger fail-closed termination', async () => {
  const { bridge, frames, errors } = createMockBridge();
  const adapter = new KaplayEngineAdapter({ maxInvalidFrames: 3 });
  await adapter.init(bridge);
  adapter.start();
  const realKey = (adapter as any)._sessionKey;
  (adapter as any).handleSandboxMessage({ scope: KAPLAY_SANDBOX_SCOPE, type: 'boot' });
  (adapter as any).handleSandboxMessage({
    scope: KAPLAY_SANDBOX_SCOPE, type: 'ready', key: realKey,
    opaque: true, webgl: true, dimensions: [160, 144],
  });

  const badPixels = new Uint8Array(160 * 144).fill(7); // out-of-range shade for 4-shade device
  (adapter as any).handleFrameMessage({ pixels: badPixels });
  (adapter as any).handleFrameMessage({ pixels: badPixels });
  assert.equal(adapter.diagnostics.terminated, false);
  assert.equal(adapter.diagnostics.invalidFrames, 2);

  (adapter as any).handleFrameMessage({ pixels: badPixels });
  assert.equal(adapter.diagnostics.terminated, true);
  assert.equal(adapter.diagnostics.invalidFrames, 3);
  assert.equal(frames.length, 0);
  assert.ok(errors.some(e => e.includes('safety limit')));
  adapter.dispose();
});

test('hostile save payloads (oversized, null-byte, non-string, rapid flood) are blocked', async () => {
  const { bridge, saves, errors } = createMockBridge();
  const adapter = new KaplayEngineAdapter({ minSaveIntervalMs: 200 });
  await adapter.init(bridge);
  const realKey = (adapter as any)._sessionKey;
  (adapter as any).handleSandboxMessage({ scope: KAPLAY_SANDBOX_SCOPE, type: 'boot' });
  (adapter as any).handleSandboxMessage({
    scope: KAPLAY_SANDBOX_SCOPE, type: 'ready', key: realKey,
    opaque: true, webgl: true, dimensions: [160, 144],
  });

  // Oversized save
  (adapter as any).handleSaveMessage('x'.repeat(KAPLAY_MAX_SAVE_BYTES + 1));
  // Null byte injection
  (adapter as any).handleSaveMessage('abc\0def');
  // Non-string object
  (adapter as any).handleSaveMessage({ hacked: true });
  assert.equal(saves.length, 0);
  assert.equal(errors.length, 3);

  // First valid save succeeds, immediate second flood save is rate-limited
  (adapter as any).handleSaveMessage('{"score":10}');
  (adapter as any).handleSaveMessage('{"score":20}');
  assert.deepEqual(saves, ['{"score":10}']);
  assert.ok(errors.some(e => e.includes('rate limit')));
  adapter.dispose();
});

test('frames and saves are dropped before verified opaque ready, and ready is single-use', async () => {
  const { bridge, frames, saves, errors } = createMockBridge();
  const adapter = new KaplayEngineAdapter();
  await adapter.init(bridge);
  adapter.start();
  const realKey = (adapter as any)._sessionKey;

  // Ready before boot must be ignored.
  (adapter as any).handleSandboxMessage({
    scope: KAPLAY_SANDBOX_SCOPE,
    type: 'ready',
    key: realKey,
    opaque: true,
    webgl: true,
    dimensions: [160, 144],
  });
  assert.equal(adapter.diagnostics.opaque, false);

  // Frame and save before verified opaque ready must never reach host bridge.
  (adapter as any).handleSandboxMessage({
    scope: KAPLAY_SANDBOX_SCOPE,
    type: 'frame',
    key: realKey,
    pixels: new Uint8Array(160 * 144),
  });
  (adapter as any).handleSandboxMessage({
    scope: KAPLAY_SANDBOX_SCOPE,
    type: 'save',
    key: realKey,
    value: '{"score":99}',
  });
  assert.equal(frames.length, 0);
  assert.equal(saves.length, 0);

  // Boot + valid ready promotes adapter to opaque/webgl ready.
  (adapter as any).handleSandboxMessage({ scope: KAPLAY_SANDBOX_SCOPE, type: 'boot' });
  (adapter as any).handleSandboxMessage({
    scope: KAPLAY_SANDBOX_SCOPE,
    type: 'ready',
    key: realKey,
    opaque: true,
    webgl: true,
    dimensions: [160, 144],
  });
  assert.equal(adapter.diagnostics.opaque, true);
  assert.equal(adapter.diagnostics.webgl, true);

  // Replayed ready with opaque: false after verification must be ignored (no state corruption).
  (adapter as any).handleSandboxMessage({
    scope: KAPLAY_SANDBOX_SCOPE,
    type: 'ready',
    key: realKey,
    opaque: false,
    webgl: false,
    dimensions: [1, 1],
  });
  assert.equal(adapter.diagnostics.terminated, false);
  assert.equal(adapter.diagnostics.opaque, true);
  assert.equal(errors.length, 0);

  // Now valid frame and save succeed.
  (adapter as any).handleSandboxMessage({
    scope: KAPLAY_SANDBOX_SCOPE,
    type: 'frame',
    key: realKey,
    pixels: new Uint8Array(160 * 144).fill(1),
  });
  (adapter as any).handleSandboxMessage({
    scope: KAPLAY_SANDBOX_SCOPE,
    type: 'save',
    key: realKey,
    value: '{"score":1}',
  });
  assert.equal(frames.length, 1);
  assert.deepEqual(saves, ['{"score":1}']);
  adapter.dispose();
});

