import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  getEngineDescriptor,
} from '../packages/cartridge/src/engine-registry.ts';
import {
  validateManifestV2,
  validateCartridgeSource,
} from '../packages/cartridge/src/manifest-v2.ts';
import {
  packCartridgeV2,
  unpackCartridgeV2,
  serializeCartridgeV2,
  verifyCartridgeDigest,
} from '../packages/cartridge/src/package-v2.ts';
import {
  KaplayEngineAdapter,
  KAPLAY_ENGINE_ID,
  KAPLAY_ENGINE_VERSION,
  KAPLAY_ADAPTER_PROTOCOL,
  KAPLAY_SANDBOX_SCOPE,
} from '../packages/runtime/src/kaplay-adapter.ts';
import {
  HostSession,
  type HostAudioTone,
  type HostBridge,
  type InputName,
} from '../packages/runtime/src/host-api.ts';
import { V2_DEVICE_1000 } from '../packages/hardware/src/v2.ts';

const root = resolve(import.meta.dirname, '..');

test('KAPLAY engine descriptor satisfies production adapter contract', () => {
  const kaplay = getEngineDescriptor('kaplay');
  assert.ok(kaplay);
  assert.equal(kaplay.id, KAPLAY_ENGINE_ID);
  assert.equal(kaplay.version, KAPLAY_ENGINE_VERSION);
  assert.equal(kaplay.adapterProtocol, KAPLAY_ADAPTER_PROTOCOL);
  assert.equal(kaplay.status, 'experimental');
  assert.ok(kaplay.allowedImports.includes('kaplay'));
  assert.ok(kaplay.capabilities.features.includes('sprites'));
  assert.ok(kaplay.capabilities.features.includes('audio'));
});

test('Gem Miner cartridge manifest and source validate against KAPLAY engine rules', async () => {
  const manifestRaw = await readFile(resolve(root, 'examples/kaplay-gem-miner/manifest.json'), 'utf8');
  const gameSource = await readFile(resolve(root, 'examples/kaplay-gem-miner/src/game.ts'), 'utf8');
  const gameData = await readFile(resolve(root, 'examples/kaplay-gem-miner/assets/game-data.json'), 'utf8');

  const manifest = JSON.parse(manifestRaw);
  const { manifest: validatedManifest, engine, hardware } = validateManifestV2(manifest);

  assert.equal(validatedManifest.title, 'Gem Miner');
  assert.equal(engine.id, 'kaplay');
  assert.equal(engine.version, '3001.0.19');
  assert.equal(hardware.id, 'slopboy-1000');
  assert.equal(validatedManifest.assets.length, 1);
  assert.deepEqual(validatedManifest.controls, ['UP', 'DOWN', 'LEFT', 'RIGHT', 'A']);

  // Validate source against engine allowlist and forbidden globals
  assert.doesNotThrow(() => validateCartridgeSource(gameSource, engine));

  // Package the cartridge deterministically
  const pkg = packCartridgeV2({
    manifest: validatedManifest,
    entrypointSource: gameSource,
    assets: [
      {
        path: 'assets/game-data.json',
        type: 'data',
        content: gameData,
      },
    ],
  });

  assert.equal(pkg.format, 'slopboy-cartridge-v2');
  assert.ok(/^[0-9a-f]{64}$/.test(pkg.digest));
  assert.ok(verifyCartridgeDigest(pkg));

  // Round-trip serialize / deserialize
  const serialized = serializeCartridgeV2(pkg);
  const unpacked = unpackCartridgeV2(serialized);
  assert.equal(unpacked.digest, pkg.digest);
  assert.equal(unpacked.manifest.title, 'Gem Miner');
});

test('Star Hopper second KAPLAY cartridge validates and packages deterministically', async () => {
  const manifestRaw = await readFile(resolve(root, 'examples/kaplay-star-hopper/manifest.json'), 'utf8');
  const gameSource = await readFile(resolve(root, 'examples/kaplay-star-hopper/src/game.ts'), 'utf8');

  const { manifest: validatedManifest, engine, hardware } = validateManifestV2(JSON.parse(manifestRaw));

  assert.equal(validatedManifest.title, 'Star Hopper');
  assert.equal(engine.id, 'kaplay');
  assert.equal(engine.version, '3001.0.19');
  assert.equal(hardware.id, 'slopboy-1000');
  assert.deepEqual(validatedManifest.controls, ['UP', 'DOWN', 'LEFT', 'RIGHT', 'A', 'B', 'START', 'SELECT']);
  assert.doesNotThrow(() => validateCartridgeSource(gameSource, engine));

  const pkg = packCartridgeV2({
    manifest: validatedManifest,
    entrypointSource: gameSource,
    assets: [],
  });

  assert.equal(pkg.format, 'slopboy-cartridge-v2');
  assert.ok(/^[0-9a-f]{64}$/.test(pkg.digest));
  assert.ok(verifyCartridgeDigest(pkg));
});

test('Crypt Blade and Sky Climber showcase KAPLAY cartridges validate, use Sound Bank SFX, and package deterministically', async () => {
  const showcases = [
    { dir: 'examples/kaplay-crypt-blade', title: 'Crypt Blade', expectedSfx: ['sword', 'dash', 'boss_warn', 'win'] },
    { dir: 'examples/kaplay-sky-climber', title: 'Sky Climber', expectedSfx: ['jump', 'double_jump', 'checkpoint', 'level_up'] },
  ] as const;

  for (const showcase of showcases) {
    const manifestRaw = await readFile(resolve(root, showcase.dir, 'manifest.json'), 'utf8');
    const gameSource = await readFile(resolve(root, showcase.dir, 'src/game.ts'), 'utf8');
    const { manifest: validatedManifest, engine, hardware } = validateManifestV2(JSON.parse(manifestRaw));

    assert.equal(validatedManifest.title, showcase.title);
    assert.equal(engine.id, 'kaplay');
    assert.equal(engine.version, '3001.0.19');
    assert.equal(hardware.id, 'slopboy-1000');
    assert.deepEqual(validatedManifest.controls, ['UP', 'DOWN', 'LEFT', 'RIGHT', 'A', 'B', 'START', 'SELECT']);
    assert.doesNotThrow(() => validateCartridgeSource(gameSource, engine));

    assert.ok(gameSource.includes('playSfx'));
    for (const sfxId of showcase.expectedSfx) {
      assert.ok(gameSource.includes(`'${sfxId}'`), `${showcase.title} should trigger ${sfxId} SFX`);
    }

    const pkg = packCartridgeV2({
      manifest: validatedManifest,
      entrypointSource: gameSource,
      assets: [],
    });

    assert.equal(pkg.format, 'slopboy-cartridge-v2');
    assert.ok(/^[0-9a-f]{64}$/.test(pkg.digest));
    assert.ok(verifyCartridgeDigest(pkg));
  }
});

test('Pocket Pulse (Pocket 16-color), Neon Drift (Wide 16-color), and Prism Realm (Fold SP 32-color) validate against next-gen hardware profiles', async () => {
  const nextGenShowcases = [
    {
      dir: 'examples/kaplay-pocket-pulse',
      title: 'Pocket Pulse',
      deviceId: 'slopboy-pocket',
      width: 128,
      height: 128,
      colors: 16,
      expectedSfx: ['gem', 'dash', 'powerup', 'explosion'],
    },
    {
      dir: 'examples/kaplay-neon-drift',
      title: 'Neon Drift',
      deviceId: 'slopboy-wide',
      width: 240,
      height: 160,
      colors: 16,
      expectedSfx: ['laser', 'dash', 'explosion', 'boss_warn'],
    },
    {
      dir: 'examples/kaplay-prism-realm',
      title: 'Prism Realm',
      deviceId: 'slopboy-fold',
      width: 256,
      height: 192,
      colors: 32,
      expectedSfx: ['sword', 'dash', 'gem', 'win'],
    },
  ] as const;

  for (const showcase of nextGenShowcases) {
    const manifestRaw = await readFile(resolve(root, showcase.dir, 'manifest.json'), 'utf8');
    const gameSource = await readFile(resolve(root, showcase.dir, 'src/game.ts'), 'utf8');
    const { manifest: validatedManifest, engine, hardware } = validateManifestV2(JSON.parse(manifestRaw));

    assert.equal(validatedManifest.title, showcase.title);
    assert.equal(engine.id, 'kaplay');
    assert.equal(engine.version, '3001.0.19');
    assert.equal(hardware.id, showcase.deviceId);
    assert.equal(hardware.display.width, showcase.width);
    assert.equal(hardware.display.height, showcase.height);
    assert.equal(hardware.display.indexedColors, showcase.colors);
    assert.doesNotThrow(() => validateCartridgeSource(gameSource, engine));

    assert.ok(gameSource.includes('playSfx'));
    for (const sfxId of showcase.expectedSfx) {
      assert.ok(gameSource.includes(`'${sfxId}'`), `${showcase.title} should trigger ${sfxId} SFX`);
    }

    const pkg = packCartridgeV2({
      manifest: validatedManifest,
      entrypointSource: gameSource,
      assets: [],
    });

    assert.equal(pkg.format, 'slopboy-cartridge-v2');
    assert.ok(/^[0-9a-f]{64}$/.test(pkg.digest));
    assert.ok(verifyCartridgeDigest(pkg));
  }
});

test('KaplayEngineAdapter handles lifecycle, input, frame delivery, audio bridge and save persistence', async () => {
  let submittedFrame: Uint8Array | null = null;
  let savedValue: string | null = null;
  let reportedError: string | null = null;
  const tones: HostAudioTone[] = [];

  const mockBridge: HostBridge = {
    display: {
      width: 160,
      height: 144,
      indexedColors: 4,
      submitFrame(pixels: Uint8Array) {
        submittedFrame = pixels;
      },
    },
    save: {
      async load() {
        return JSON.stringify({ highScore: 500 });
      },
      async save(val: string | null) {
        savedValue = val;
      },
      async erase() {
        savedValue = null;
      },
    },
    audio: {
      playTone(tone: HostAudioTone) {
        tones.push(tone);
      },
      setMuted() {},
      isMuted: () => false,
    },
    diagnostics: {
      engineId: 'kaplay',
      engineVersion: '3001.0.19',
      gameId: '39b1f7c2-9a4d-45e8-b8c1-6204d9c3a810',
      revisionId: 'c8d9e0f1-2345-4678-9012-345678abcdef',
      reportError(err: Error | string) {
        reportedError = String(err);
      },
      reportMetric(_name: string, _value: number) {},
    },
    getInput: () => new Set<InputName>(['RIGHT', 'A']),
    isDown: (btn: InputName) => btn === 'RIGHT' || btn === 'A',
    isPressed: (btn: InputName) => btn === 'A',
  };

  const adapter = new KaplayEngineAdapter({ minAudioIntervalMs: 0 });
  assert.equal(adapter.engineId, 'kaplay');
  assert.equal(adapter.engineVersion, '3001.0.19');
  assert.equal(adapter.protocolVersion, 1);

  await adapter.init(mockBridge);

  // Simulate starting session and verified opaque-origin handshake
  adapter.start();
  (adapter as any).handleSandboxMessage({
    scope: KAPLAY_SANDBOX_SCOPE,
    type: 'boot',
  });
  (adapter as any).handleSandboxMessage({
    scope: KAPLAY_SANDBOX_SCOPE,
    type: 'ready',
    key: (adapter as any)._sessionKey,
    opaque: true,
    webgl: true,
    dimensions: [160, 144],
  });

  // Test frame delivery through adapter logic
  const validPixels = new Uint8Array(160 * 144);
  validPixels[10] = 2; // shade index 2

  (adapter as any).handleFrameMessage({
    pixels: validPixels,
    captureMs: 1.5,
    gameTicks: 120,
  });

  assert.ok(submittedFrame);
  assert.equal(submittedFrame[10], 2);
  assert.equal(adapter.diagnostics.framesDelivered, 1);
  assert.equal(adapter.diagnostics.captureMs, 1.5);
  assert.equal(adapter.diagnostics.averageCaptureMs, 1.5);

  // Test host-mediated procedural audio bridge (valid & invalid tones)
  (adapter as any).handleSandboxMessage({
    scope: KAPLAY_SANDBOX_SCOPE,
    type: 'audio',
    key: (adapter as any)._sessionKey,
    freq: 660,
    durationMs: 70,
    wave: 'square',
    gain: 0.2,
  });
  assert.equal(tones.length, 1);
  assert.equal(tones[0].freq, 660);
  assert.equal(adapter.diagnostics.audioTones, 1);

  reportedError = null;
  (adapter as any).handleSandboxMessage({
    scope: KAPLAY_SANDBOX_SCOPE,
    type: 'audio',
    key: (adapter as any)._sessionKey,
    freq: 99999,
    durationMs: 70,
    wave: 'square',
    gain: 0.2,
  });
  assert.equal(tones.length, 1);
  assert.ok((reportedError as string | null)?.includes('invalid KAPLAY audio tone'));

  // Test invalid frame detection
  reportedError = null;
  const badPixels = new Uint8Array(160 * 144);
  badPixels[10] = 5; // > 3 (max indexed colors is 4, valid shades are 0..3)
  (adapter as any).handleFrameMessage({
    pixels: badPixels,
    captureMs: 1.0,
  });
  assert.ok(reportedError);
  assert.ok((reportedError as string | null)?.includes('Invalid KAPLAY frame'));

  // Test save message handling
  (adapter as any).handleSaveMessage(JSON.stringify({ highScore: 1200 }));
  assert.equal(savedValue, JSON.stringify({ highScore: 1200 }));

  // Test inputs, pause/resume, restart and dispose
  adapter.setInput(['LEFT', 'A']);
  adapter.pause();
  adapter.resume();
  adapter.restart();
  adapter.dispose();
});

test('Multiple concurrent KAPLAY HostSessions remain isolated and respect mute/dispose', async () => {
  const framesA: number[] = [];
  const framesB: number[] = [];
  const tonesA: HostAudioTone[] = [];
  const tonesB: HostAudioTone[] = [];

  const adapterA = new KaplayEngineAdapter({ minAudioIntervalMs: 0 });
  const adapterB = new KaplayEngineAdapter({ minAudioIntervalMs: 0 });

  const sessionA = new HostSession({
    gameId: '39b1f7c2-9a4d-45e8-b8c1-6204d9c3a810',
    revisionId: 'c8d9e0f1-2345-4678-9012-345678abcdef',
    hardware: V2_DEVICE_1000,
    adapter: adapterA,
    onFrame: pixels => framesA.push(pixels[0]),
    onTone: tone => tonesA.push(tone),
  });
  const sessionB = new HostSession({
    gameId: '7a4e2c18-5f3b-4d90-a612-8b3d1e4f9c20',
    revisionId: 'd1e2f3a4-5678-49ab-8cde-0123456789ab',
    hardware: V2_DEVICE_1000,
    adapter: adapterB,
    muted: true,
    onFrame: pixels => framesB.push(pixels[0]),
    onTone: tone => tonesB.push(tone),
  });

  await sessionA.init();
  await sessionB.init();
  await sessionA.start();
  await sessionB.start();

  const keyA = (adapterA as any)._sessionKey as string;
  const keyB = (adapterB as any)._sessionKey as string;
  assert.notEqual(keyA, keyB);

  for (const [adapter, key] of [[adapterA, keyA], [adapterB, keyB]] as const) {
    (adapter as any).handleSandboxMessage({ scope: KAPLAY_SANDBOX_SCOPE, type: 'boot' });
    (adapter as any).handleSandboxMessage({
      scope: KAPLAY_SANDBOX_SCOPE,
      type: 'ready',
      key,
      opaque: true,
      webgl: true,
      dimensions: [160, 144],
    });
  }

  // Forged message using session A key must be ignored by session B
  const pixelsA = new Uint8Array(160 * 144);
  pixelsA[0] = 1;
  (adapterB as any).handleSandboxMessage({
    scope: KAPLAY_SANDBOX_SCOPE,
    type: 'frame',
    key: keyA,
    pixels: pixelsA,
    captureMs: 1,
  });
  assert.equal(framesB.length, 0);

  // Legitimate frames and audio stay isolated per session
  (adapterA as any).handleSandboxMessage({
    scope: KAPLAY_SANDBOX_SCOPE,
    type: 'frame',
    key: keyA,
    pixels: pixelsA,
    captureMs: 1,
  });
  (adapterA as any).handleSandboxMessage({
    scope: KAPLAY_SANDBOX_SCOPE,
    type: 'audio',
    key: keyA,
    freq: 440,
    durationMs: 60,
    wave: 'triangle',
    gain: 0.15,
  });
  (adapterB as any).handleSandboxMessage({
    scope: KAPLAY_SANDBOX_SCOPE,
    type: 'audio',
    key: keyB,
    freq: 880,
    durationMs: 60,
    wave: 'square',
    gain: 0.15,
  });

  assert.deepEqual(framesA, [1]);
  assert.equal(tonesA.length, 1);
  assert.equal(tonesB.length, 0); // Session B is muted

  // Disposing session A leaves session B healthy and unaffected
  await sessionA.dispose();
  assert.equal(sessionA.state, 'disposed');
  assert.equal(sessionB.state, 'running');

  sessionB.setMuted(false);
  const pixelsB = new Uint8Array(160 * 144);
  pixelsB[0] = 3;
  (adapterB as any).handleSandboxMessage({
    scope: KAPLAY_SANDBOX_SCOPE,
    type: 'frame',
    key: keyB,
    pixels: pixelsB,
    captureMs: 1,
  });
  (adapterB as any).handleSandboxMessage({
    scope: KAPLAY_SANDBOX_SCOPE,
    type: 'audio',
    key: keyB,
    freq: 520,
    durationMs: 50,
    wave: 'sine',
    gain: 0.12,
  });
  assert.deepEqual(framesB, [3]);
  assert.equal(tonesB.length, 1);

  await sessionB.dispose();
});

test('KAPLAY compositor remains fully visible but does not overlay the presentation', async () => {
  const source = await readFile(resolve(root, 'packages/runtime/src/kaplay-adapter.ts'), 'utf8');
  assert.ok(source.includes('iframe.style.width = `${displayWidth}px`'));
  assert.ok(source.includes('iframe.style.height = `${displayHeight}px`'));
  assert.ok(source.includes("iframe.style.opacity = '1'"));
  assert.ok(!source.includes("iframe.style.opacity = '0.05'"));
});
