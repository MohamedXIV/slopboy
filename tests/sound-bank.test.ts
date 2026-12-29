import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  SLOPBOY_SOUND_BANK,
  SOUND_EFFECT_IDS,
  SFX_DEFAULT_GAIN,
  SFX_MAX_GAIN,
  SFX_MAX_PITCH,
  SFX_MIN_PITCH,
  clampSfxOptions,
  describeSoundBankForGuide,
  isValidSoundEffectId,
  listSoundEffects,
  type HostSfxRequest,
} from '../packages/runtime/src/sound-bank.ts';
import {
  KaplayEngineAdapter,
  KAPLAY_SANDBOX_SCOPE,
} from '../packages/runtime/src/kaplay-adapter.ts';
import { HostSession, type HostBridge } from '../packages/runtime/src/host-api.ts';
import { V2_DEVICE_1000 } from '../packages/hardware/src/v2.ts';

test('SLOPBOY_SOUND_BANK defines valid, bounded multi-layer recipes for all 28 SFX', () => {
  const entries = listSoundEffects();
  assert.equal(entries.length, 28);
  assert.equal(SOUND_EFFECT_IDS.length, 28);

  const validWaves = new Set(['square', 'triangle', 'sine', 'sawtooth', 'noise']);
  for (const def of entries) {
    assert.ok(isValidSoundEffectId(def.id));
    assert.equal(SLOPBOY_SOUND_BANK[def.id], def);
    assert.match(def.sampleFile, /^[a-z0-9_]+\.ogg$/);
    assert.ok(def.synth.length >= 1, `SFX ${def.id} must have at least one synth step`);
    for (const step of def.synth) {
      assert.ok(validWaves.has(step.wave), `Invalid wave in ${def.id}`);
      assert.ok(Number.isFinite(step.freq) && step.freq > 0, `Invalid freq in ${def.id}`);
      assert.ok(
        Number.isFinite(step.durationMs) && step.durationMs >= 10 && step.durationMs <= 1500,
        `Invalid durationMs in ${def.id}`
      );
      assert.ok(
        Number.isFinite(step.gain) && step.gain > 0 && step.gain <= SFX_MAX_GAIN,
        `Invalid gain in ${def.id}`
      );
    }
  }

  const guide = describeSoundBankForGuide();
  assert.ok(guide.includes('`jump`'));
  assert.ok(guide.includes('`sword`'));
  assert.ok(guide.includes('`coin`'));
  assert.ok(guide.includes('`win`'));
});

test('clampSfxOptions enforces safe finite defaults and bounds', () => {
  assert.deepEqual(clampSfxOptions(), { gain: SFX_DEFAULT_GAIN, pitch: 1 });
  assert.deepEqual(clampSfxOptions({ gain: 99, pitch: 99 }), {
    gain: SFX_MAX_GAIN,
    pitch: SFX_MAX_PITCH,
  });
  assert.deepEqual(clampSfxOptions({ gain: -5, pitch: 0.1 }), {
    gain: SFX_DEFAULT_GAIN,
    pitch: SFX_MIN_PITCH,
  });
  assert.deepEqual(clampSfxOptions({ gain: Number.NaN, pitch: Number.POSITIVE_INFINITY }), {
    gain: SFX_DEFAULT_GAIN,
    pitch: 1,
  });
  assert.deepEqual(clampSfxOptions({ gain: 0.35, pitch: 1.25 }), {
    gain: 0.35,
    pitch: 1.25,
  });
});

test('KaplayEngineAdapter validates, forwards, and rate-limits named sfx messages', async () => {
  const sfxCalls: HostSfxRequest[] = [];
  const reportedErrors: string[] = [];

  const adapter = new KaplayEngineAdapter({ minAudioIntervalMs: 50 });
  const mockBridge: HostBridge = {
    display: { width: 160, height: 144, indexedColors: 4, submitFrame: () => {} },
    save: { load: async () => null, save: async () => {}, erase: async () => {} },
    audio: {
      playTone: () => {},
      playSfx: (sfx) => {
        sfxCalls.push(sfx);
      },
      setMuted: () => {},
      isMuted: () => false,
    },
    diagnostics: {
      engineId: 'kaplay',
      engineVersion: '3001.0.19',
      gameId: '11111111-1111-4111-8111-111111111111',
      revisionId: '22222222-2222-4222-8222-222222222222',
      reportError: (err) => {
        reportedErrors.push(String(err));
      },
      reportMetric: () => {},
    },
    getInput: () => new Set(),
    isDown: () => false,
    isPressed: () => false,
  };

  await adapter.init(mockBridge);
  adapter.start();
  (adapter as any)._isOpaque = true;
  const key = (adapter as any)._sessionKey;

  // Valid SFX accepted
  (adapter as any).handleSandboxMessage({
    scope: KAPLAY_SANDBOX_SCOPE,
    type: 'sfx',
    key,
    id: 'coin',
    gain: 0.3,
    pitch: 1.2,
  });
  assert.equal(sfxCalls.length, 1);
  assert.deepEqual(sfxCalls[0], { id: 'coin', gain: 0.3, pitch: 1.2 });
  assert.equal(adapter.diagnostics.audioSfx, 1);

  // Immediate second SFX is rate-limited silently without error
  (adapter as any).handleSandboxMessage({
    scope: KAPLAY_SANDBOX_SCOPE,
    type: 'sfx',
    key,
    id: 'jump',
  });
  assert.equal(sfxCalls.length, 1);
  assert.equal(reportedErrors.length, 0);

  // Unknown SFX ID is rejected with diagnostic error
  (adapter as any).handleSandboxMessage({
    scope: KAPLAY_SANDBOX_SCOPE,
    type: 'sfx',
    key,
    id: 'not_a_real_sound',
  });
  assert.equal(sfxCalls.length, 1);
  assert.ok(reportedErrors.at(-1)?.includes('invalid KAPLAY sound effect'));

  // Out-of-bounds pitch is rejected
  reportedErrors.length = 0;
  (adapter as any).handleSandboxMessage({
    scope: KAPLAY_SANDBOX_SCOPE,
    type: 'sfx',
    key,
    id: 'laser',
    pitch: 12,
  });
  assert.equal(sfxCalls.length, 1);
  assert.ok(reportedErrors.at(-1)?.includes('invalid KAPLAY sound effect'));

  await adapter.dispose();
});

test('HostSession honors mute state for playSfx and tracks audioSfx metric', async () => {
  const received: HostSfxRequest[] = [];
  const holder: { bridge: HostBridge | null } = { bridge: null };

  const session = new HostSession({
    gameId: '11111111-1111-4111-8111-111111111111',
    revisionId: '22222222-2222-4222-8222-222222222222',
    hardware: V2_DEVICE_1000,
    adapter: {
      engineId: 'mock',
      engineVersion: '1.0.0',
      protocolVersion: 1,
      init(bridge) {
        holder.bridge = bridge;
      },
      start() {},
      pause() {},
      resume() {},
      restart() {},
      setInput() {},
      dispose() {},
    },
    onSfx: (sfx) => received.push(sfx),
  });

  await session.init();
  await session.start();
  holder.bridge?.audio?.playSfx?.({ id: 'powerup', gain: 0.25, pitch: 1 });
  assert.equal(received.length, 1);
  assert.equal(session.metrics.audioSfx, 1);

  session.setMuted(true);
  holder.bridge?.audio?.playSfx?.({ id: 'explosion', gain: 0.3, pitch: 1 });
  assert.equal(received.length, 1);
  assert.equal(session.metrics.audioSfx, 1);

  await session.dispose();
});

test('KAPLAY sandbox document template exposes hostContext.audio.playSfx without relaxing CSP', async () => {
  const html = await readFile(
    resolve(process.cwd(), 'tools/kaplay-spike-document.html'),
    'utf8'
  );
  assert.ok(html.includes('playSfx:'));
  assert.ok(html.includes('post("sfx", { id, gain, pitch })'));
  assert.ok(html.includes("default-src 'none'"));
  assert.ok(html.includes("connect-src 'none'"));
});
