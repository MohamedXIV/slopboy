/**
 * Slopboy Hybrid Sound Bank & Procedural Audio Engine.
 *
 * Host-mediated sound architecture that keeps game iframes strictly sandboxed
 * (`media-src 'none'`, `connect-src 'none'`) while delivering rich game audio:
 *
 * 1. Canonical Named SFX Catalog (28 expressive game sounds across 5 categories).
 * 2. Optional CC0 Sample Pack Layer (e.g., Kenney.nl `.ogg` packs placed under
 *    `apps/web/public/audio/packs/<pack>/`), decoded once into Web Audio buffers.
 * 3. Rich Multi-Layer Procedural Web Audio Synth fallback (oscillators, pitch
 *    sweeps, low-pass filtered white-noise percussion/explosions, chords, and
 *    chiptune arpeggios) that plays instantaneously offline with zero assets.
 */

import type { AudioWave, HostAudioTone } from './host-api.ts';

export type SoundEffectCategory = 'movement' | 'combat' | 'pickup' | 'ui' | 'jingle';

export type SoundEffectId =
  // Movement & platforming
  | 'jump'
  | 'double_jump'
  | 'dash'
  | 'land'
  | 'step'
  | 'swim'
  // Combat & action
  | 'laser'
  | 'shoot'
  | 'sword'
  | 'hit'
  | 'hurt'
  | 'shield'
  | 'explosion'
  | 'boss_warn'
  // Pickups & progression
  | 'coin'
  | 'gem'
  | 'powerup'
  | 'heal'
  | 'key'
  | 'chest'
  | 'checkpoint'
  | 'level_up'
  // UI & menu
  | 'ui_move'
  | 'ui_select'
  | 'ui_back'
  | 'pause'
  // Game state jingles
  | 'win'
  | 'gameover';

export type SynthWave = AudioWave | 'noise';

export interface SynthVoiceStep {
  readonly wave: SynthWave;
  /** Starting frequency in Hz (for noise, used as bandpass/lowpass cutoff hint). */
  readonly freq: number;
  /** Optional target frequency in Hz for pitch sweep. */
  readonly endFreq?: number;
  /** Delay from SFX trigger in milliseconds. */
  readonly delayMs?: number;
  /** Step duration in milliseconds. */
  readonly durationMs: number;
  /** Peak gain (0..0.5). */
  readonly gain: number;
  /** Optional low-pass filter frequency in Hz for warmer handheld speaker tone. */
  readonly filterHz?: number;
}

export interface SoundEffectDefinition {
  readonly id: SoundEffectId;
  readonly category: SoundEffectCategory;
  readonly label: string;
  readonly description: string;
  /** Filename inside `/audio/packs/<pack>/` when a CC0 sample pack is installed. */
  readonly sampleFile: string;
  readonly synth: readonly SynthVoiceStep[];
}

export interface HostSfxOptions {
  readonly gain?: number;
  readonly pitch?: number;
}

export interface HostSfxRequest {
  readonly id: SoundEffectId;
  readonly gain: number;
  readonly pitch: number;
}

export const SFX_DEFAULT_GAIN = 0.28;
export const SFX_MAX_GAIN = 0.5;
export const SFX_MIN_PITCH = 0.5;
export const SFX_MAX_PITCH = 2.0;

export const SLOPBOY_SOUND_BANK: Readonly<Record<SoundEffectId, SoundEffectDefinition>> = Object.freeze({
  // Movement & platforming
  jump: {
    id: 'jump',
    category: 'movement',
    label: 'Jump',
    description: 'Crisp upward pitch sweep for jumping or hopping.',
    sampleFile: 'jump.ogg',
    synth: [
      { wave: 'square', freq: 240, endFreq: 620, durationMs: 115, gain: 0.2, filterHz: 2600 },
      { wave: 'triangle', freq: 180, endFreq: 420, durationMs: 90, gain: 0.14 },
    ],
  },
  double_jump: {
    id: 'double_jump',
    category: 'movement',
    label: 'Double Jump',
    description: 'Higher air-boost chirp for mid-air double jump or spring bounce.',
    sampleFile: 'double_jump.ogg',
    synth: [
      { wave: 'square', freq: 360, endFreq: 880, durationMs: 95, gain: 0.18, filterHz: 3000 },
      { wave: 'triangle', freq: 520, endFreq: 1040, delayMs: 45, durationMs: 90, gain: 0.16 },
    ],
  },
  dash: {
    id: 'dash',
    category: 'movement',
    label: 'Dash',
    description: 'Short filtered air whoosh for dashing, dodging, or rolling.',
    sampleFile: 'dash.ogg',
    synth: [
      { wave: 'noise', freq: 1600, endFreq: 420, durationMs: 110, gain: 0.24, filterHz: 1800 },
      { wave: 'triangle', freq: 320, endFreq: 150, durationMs: 85, gain: 0.14 },
    ],
  },
  land: {
    id: 'land',
    category: 'movement',
    label: 'Land',
    description: 'Soft thud when landing on solid ground or a platform.',
    sampleFile: 'land.ogg',
    synth: [
      { wave: 'triangle', freq: 155, endFreq: 72, durationMs: 65, gain: 0.22 },
      { wave: 'noise', freq: 500, durationMs: 35, gain: 0.1, filterHz: 600 },
    ],
  },
  step: {
    id: 'step',
    category: 'movement',
    label: 'Footstep',
    description: 'Subtle rhythmic footstep tap for walking or running.',
    sampleFile: 'step.ogg',
    synth: [
      { wave: 'noise', freq: 720, durationMs: 26, gain: 0.09, filterHz: 850 },
      { wave: 'triangle', freq: 190, endFreq: 120, durationMs: 24, gain: 0.08 },
    ],
  },
  swim: {
    id: 'swim',
    category: 'movement',
    label: 'Splash / Swim',
    description: 'Bubbly filtered splash for water entry or swimming strokes.',
    sampleFile: 'swim.ogg',
    synth: [
      { wave: 'sine', freq: 260, endFreq: 540, durationMs: 90, gain: 0.16 },
      { wave: 'noise', freq: 950, endFreq: 450, delayMs: 20, durationMs: 110, gain: 0.14, filterHz: 1100 },
    ],
  },

  // Combat & action
  laser: {
    id: 'laser',
    category: 'combat',
    label: 'Laser',
    description: 'Classic arcade downward sawtooth zap for energy shots.',
    sampleFile: 'laser.ogg',
    synth: [
      { wave: 'sawtooth', freq: 1280, endFreq: 210, durationMs: 130, gain: 0.18, filterHz: 2400 },
      { wave: 'square', freq: 860, endFreq: 180, durationMs: 95, gain: 0.12, filterHz: 2200 },
    ],
  },
  shoot: {
    id: 'shoot',
    category: 'combat',
    label: 'Blaster / Shoot',
    description: 'Punchy short projectile shot with crisp noise transient.',
    sampleFile: 'shoot.ogg',
    synth: [
      { wave: 'noise', freq: 2200, endFreq: 600, durationMs: 45, gain: 0.2, filterHz: 2400 },
      { wave: 'square', freq: 520, endFreq: 160, durationMs: 70, gain: 0.18, filterHz: 2000 },
    ],
  },
  sword: {
    id: 'sword',
    category: 'combat',
    label: 'Sword Slash',
    description: 'Fast metallic swoosh for melee swings and blade attacks.',
    sampleFile: 'sword.ogg',
    synth: [
      { wave: 'noise', freq: 2600, endFreq: 750, durationMs: 95, gain: 0.22, filterHz: 2800 },
      { wave: 'sawtooth', freq: 680, endFreq: 240, durationMs: 75, gain: 0.12, filterHz: 2200 },
    ],
  },
  hit: {
    id: 'hit',
    category: 'combat',
    label: 'Enemy Hit',
    description: 'Tactile crunch when an attack connects with an enemy or crate.',
    sampleFile: 'hit.ogg',
    synth: [
      { wave: 'square', freq: 290, endFreq: 110, durationMs: 75, gain: 0.22, filterHz: 1800 },
      { wave: 'noise', freq: 1100, durationMs: 55, gain: 0.18, filterHz: 1300 },
    ],
  },
  hurt: {
    id: 'hurt',
    category: 'combat',
    label: 'Player Hurt',
    description: 'Low descending buzz signaling player damage or hazard contact.',
    sampleFile: 'hurt.ogg',
    synth: [
      { wave: 'sawtooth', freq: 250, endFreq: 95, durationMs: 160, gain: 0.24, filterHz: 1400 },
      { wave: 'square', freq: 185, endFreq: 80, delayMs: 45, durationMs: 140, gain: 0.18, filterHz: 1200 },
    ],
  },
  shield: {
    id: 'shield',
    category: 'combat',
    label: 'Shield / Parry',
    description: 'Bright metallic ping for blocking, parrying, or armor deflect.',
    sampleFile: 'shield.ogg',
    synth: [
      { wave: 'triangle', freq: 740, endFreq: 980, durationMs: 85, gain: 0.2 },
      { wave: 'sine', freq: 1480, endFreq: 1320, delayMs: 20, durationMs: 110, gain: 0.14 },
    ],
  },
  explosion: {
    id: 'explosion',
    category: 'combat',
    label: 'Explosion',
    description: 'Deep rumbling blast with decaying noise burst for big impacts.',
    sampleFile: 'explosion.ogg',
    synth: [
      { wave: 'noise', freq: 950, endFreq: 140, durationMs: 320, gain: 0.3, filterHz: 1100 },
      { wave: 'sawtooth', freq: 140, endFreq: 48, durationMs: 280, gain: 0.24, filterHz: 600 },
      { wave: 'triangle', freq: 95, endFreq: 40, delayMs: 40, durationMs: 260, gain: 0.2 },
    ],
  },
  boss_warn: {
    id: 'boss_warn',
    category: 'combat',
    label: 'Boss Warning',
    description: 'Dramatic two-pulse siren alerting the player to a boss or danger wave.',
    sampleFile: 'boss_warn.ogg',
    synth: [
      { wave: 'sawtooth', freq: 220, endFreq: 330, durationMs: 150, gain: 0.2, filterHz: 1600 },
      { wave: 'sawtooth', freq: 220, endFreq: 330, delayMs: 190, durationMs: 180, gain: 0.22, filterHz: 1600 },
    ],
  },

  // Pickups & progression
  coin: {
    id: 'coin',
    category: 'pickup',
    label: 'Coin',
    description: 'Iconic bright two-note chime for collecting coins or score orbs.',
    sampleFile: 'coin.ogg',
    synth: [
      { wave: 'square', freq: 987.77, durationMs: 65, gain: 0.17, filterHz: 3200 },
      { wave: 'square', freq: 1318.51, delayMs: 60, durationMs: 150, gain: 0.18, filterHz: 3200 },
    ],
  },
  gem: {
    id: 'gem',
    category: 'pickup',
    label: 'Gem / Crystal',
    description: 'Sparkling three-note shimmer for rare gems or treasures.',
    sampleFile: 'gem.ogg',
    synth: [
      { wave: 'triangle', freq: 783.99, durationMs: 60, gain: 0.18 },
      { wave: 'triangle', freq: 1046.5, delayMs: 50, durationMs: 65, gain: 0.18 },
      { wave: 'sine', freq: 1567.98, delayMs: 100, durationMs: 150, gain: 0.18 },
    ],
  },
  powerup: {
    id: 'powerup',
    category: 'pickup',
    label: 'Power-Up',
    description: 'Energetic rising arpeggio for upgrades, weapons, or buffs.',
    sampleFile: 'powerup.ogg',
    synth: [
      { wave: 'square', freq: 392, durationMs: 55, gain: 0.16, filterHz: 2800 },
      { wave: 'square', freq: 523.25, delayMs: 50, durationMs: 55, gain: 0.17, filterHz: 2800 },
      { wave: 'square', freq: 659.25, delayMs: 100, durationMs: 60, gain: 0.18, filterHz: 3000 },
      { wave: 'square', freq: 1046.5, delayMs: 155, durationMs: 140, gain: 0.19, filterHz: 3200 },
    ],
  },
  heal: {
    id: 'heal',
    category: 'pickup',
    label: 'Heal / Heart',
    description: 'Warm ascending sine triad for restoring health or energy.',
    sampleFile: 'heal.ogg',
    synth: [
      { wave: 'sine', freq: 523.25, durationMs: 85, gain: 0.18 },
      { wave: 'sine', freq: 659.25, delayMs: 65, durationMs: 95, gain: 0.18 },
      { wave: 'triangle', freq: 783.99, delayMs: 130, durationMs: 150, gain: 0.18 },
    ],
  },
  key: {
    id: 'key',
    category: 'pickup',
    label: 'Key',
    description: 'Crisp bell-like jingle for picking up a key or unlocking a door.',
    sampleFile: 'key.ogg',
    synth: [
      { wave: 'triangle', freq: 1174.66, durationMs: 65, gain: 0.18 },
      { wave: 'sine', freq: 1760, delayMs: 55, durationMs: 130, gain: 0.16 },
    ],
  },
  chest: {
    id: 'chest',
    category: 'pickup',
    label: 'Treasure Chest',
    description: 'Rewarding discovery fanfare for opening a chest or secret.',
    sampleFile: 'chest.ogg',
    synth: [
      { wave: 'triangle', freq: 440, durationMs: 75, gain: 0.17 },
      { wave: 'triangle', freq: 554.37, delayMs: 70, durationMs: 75, gain: 0.18 },
      { wave: 'triangle', freq: 659.25, delayMs: 140, durationMs: 85, gain: 0.19 },
      { wave: 'square', freq: 880, delayMs: 215, durationMs: 190, gain: 0.17, filterHz: 2800 },
    ],
  },
  checkpoint: {
    id: 'checkpoint',
    category: 'pickup',
    label: 'Checkpoint / Save',
    description: 'Reassuring harmonic chime for reaching a checkpoint or saving.',
    sampleFile: 'checkpoint.ogg',
    synth: [
      { wave: 'triangle', freq: 523.25, durationMs: 70, gain: 0.17 },
      { wave: 'triangle', freq: 659.25, delayMs: 65, durationMs: 75, gain: 0.17 },
      { wave: 'sine', freq: 1046.5, delayMs: 130, durationMs: 160, gain: 0.18 },
    ],
  },
  level_up: {
    id: 'level_up',
    category: 'pickup',
    label: 'Level Up / Stage Clear',
    description: 'Celebratory 4-note ascending fanfare for leveling up or clearing a wave.',
    sampleFile: 'level_up.ogg',
    synth: [
      { wave: 'square', freq: 523.25, durationMs: 75, gain: 0.17, filterHz: 2800 },
      { wave: 'square', freq: 659.25, delayMs: 75, durationMs: 75, gain: 0.18, filterHz: 2800 },
      { wave: 'square', freq: 783.99, delayMs: 150, durationMs: 80, gain: 0.18, filterHz: 3000 },
      { wave: 'square', freq: 1046.5, delayMs: 230, durationMs: 220, gain: 0.2, filterHz: 3200 },
    ],
  },

  // UI & menu
  ui_move: {
    id: 'ui_move',
    category: 'ui',
    label: 'Menu Move',
    description: 'Light crisp blip when moving a cursor between menu choices.',
    sampleFile: 'ui_move.ogg',
    synth: [
      { wave: 'triangle', freq: 540, endFreq: 620, durationMs: 36, gain: 0.14 },
    ],
  },
  ui_select: {
    id: 'ui_select',
    category: 'ui',
    label: 'Menu Select',
    description: 'Clean confirmation chirp when pressing A or START on a menu.',
    sampleFile: 'ui_select.ogg',
    synth: [
      { wave: 'square', freq: 587.33, durationMs: 45, gain: 0.15, filterHz: 2600 },
      { wave: 'square', freq: 880, delayMs: 42, durationMs: 80, gain: 0.16, filterHz: 2800 },
    ],
  },
  ui_back: {
    id: 'ui_back',
    category: 'ui',
    label: 'Menu Back',
    description: 'Soft downward blip for canceling or stepping back in a menu.',
    sampleFile: 'ui_back.ogg',
    synth: [
      { wave: 'triangle', freq: 480, endFreq: 290, durationMs: 75, gain: 0.15 },
    ],
  },
  pause: {
    id: 'pause',
    category: 'ui',
    label: 'Pause',
    description: 'Classic handheld double-blip for pausing or resuming gameplay.',
    sampleFile: 'pause.ogg',
    synth: [
      { wave: 'square', freq: 659.25, durationMs: 55, gain: 0.15, filterHz: 2600 },
      { wave: 'square', freq: 523.25, delayMs: 60, durationMs: 55, gain: 0.15, filterHz: 2600 },
      { wave: 'square', freq: 659.25, delayMs: 120, durationMs: 80, gain: 0.16, filterHz: 2600 },
    ],
  },

  // Game state jingles
  win: {
    id: 'win',
    category: 'jingle',
    label: 'Victory Jingle',
    description: 'Upbeat multi-note victory melody for winning a game or beating a boss.',
    sampleFile: 'win.ogg',
    synth: [
      { wave: 'square', freq: 523.25, durationMs: 85, gain: 0.17, filterHz: 2800 },
      { wave: 'square', freq: 659.25, delayMs: 85, durationMs: 85, gain: 0.17, filterHz: 2800 },
      { wave: 'square', freq: 783.99, delayMs: 170, durationMs: 85, gain: 0.18, filterHz: 3000 },
      { wave: 'square', freq: 1046.5, delayMs: 260, durationMs: 130, gain: 0.19, filterHz: 3200 },
      { wave: 'triangle', freq: 783.99, delayMs: 395, durationMs: 90, gain: 0.18 },
      { wave: 'square', freq: 1046.5, delayMs: 490, durationMs: 260, gain: 0.2, filterHz: 3200 },
    ],
  },
  gameover: {
    id: 'gameover',
    category: 'jingle',
    label: 'Game Over Jingle',
    description: 'Classic descending chromatic cadence for losing a run.',
    sampleFile: 'gameover.ogg',
    synth: [
      { wave: 'square', freq: 392, durationMs: 140, gain: 0.18, filterHz: 2200 },
      { wave: 'square', freq: 369.99, delayMs: 145, durationMs: 140, gain: 0.18, filterHz: 2000 },
      { wave: 'square', freq: 349.23, delayMs: 290, durationMs: 140, gain: 0.18, filterHz: 1800 },
      { wave: 'sawtooth', freq: 329.63, endFreq: 220, delayMs: 435, durationMs: 300, gain: 0.2, filterHz: 1400 },
    ],
  },
});

export const SOUND_EFFECT_IDS: readonly SoundEffectId[] = Object.freeze(
  Object.keys(SLOPBOY_SOUND_BANK) as SoundEffectId[]
);

export const VALID_SOUND_EFFECT_IDS: ReadonlySet<SoundEffectId> = new Set(SOUND_EFFECT_IDS);

export function isValidSoundEffectId(value: unknown): value is SoundEffectId {
  return typeof value === 'string' && VALID_SOUND_EFFECT_IDS.has(value as SoundEffectId);
}

export function listSoundEffects(): readonly SoundEffectDefinition[] {
  return SOUND_EFFECT_IDS.map(id => SLOPBOY_SOUND_BANK[id]);
}

export function clampSfxOptions(options?: HostSfxOptions): { gain: number; pitch: number } {
  const rawGain = options?.gain;
  const rawPitch = options?.pitch;
  const gain =
    typeof rawGain === 'number' && Number.isFinite(rawGain) && rawGain > 0
      ? Math.min(SFX_MAX_GAIN, Math.max(0.01, rawGain))
      : SFX_DEFAULT_GAIN;
  const pitch =
    typeof rawPitch === 'number' && Number.isFinite(rawPitch) && rawPitch > 0
      ? Math.min(SFX_MAX_PITCH, Math.max(SFX_MIN_PITCH, rawPitch))
      : 1;
  return { gain, pitch };
}

export function describeSoundBankForGuide(): string {
  const categories: SoundEffectCategory[] = ['movement', 'combat', 'pickup', 'ui', 'jingle'];
  const lines: string[] = [];
  for (const category of categories) {
    const entries = listSoundEffects().filter(entry => entry.category === category);
    lines.push(
      `- **${category}**: ${entries.map(e => `\`${e.id}\``).join(', ')}`
    );
  }
  return lines.join('\n');
}

export type SoundEngineMode = 'hybrid' | 'synth' | 'samples';

export interface SlopboySoundEngineOptions {
  /** 'hybrid' tries installed CC0 samples first and seamlessly falls back to rich Web Audio synthesis. */
  readonly mode?: SoundEngineMode;
  /** Base URL for optional CC0 sample packs (default: '/audio/packs/default'). */
  readonly samplePackUrl?: string;
}

export interface SlopboySoundEngine {
  playSfx(request: HostSfxRequest | SoundEffectId, options?: HostSfxOptions): void;
  playTone(tone: HostAudioTone): void;
  preloadPack(ids?: readonly SoundEffectId[]): Promise<void>;
  dispose(): void;
}

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ||
    null
  );
}

/**
 * Creates a browser-side Hybrid Sound Engine for Slopboy Host players.
 * Plays optional CC0 sample packs when present under `samplePackUrl`, with
 * instant zero-latency multi-layer Web Audio synthesis fallback.
 */
export function createSlopboySoundEngine(
  options: SlopboySoundEngineOptions = {}
): SlopboySoundEngine {
  const mode: SoundEngineMode = options.mode ?? 'hybrid';
  const baseUrl = (options.samplePackUrl ?? '/audio/packs/default').replace(/\/+$/, '');

  let ctx: AudioContext | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  const sampleCache = new Map<SoundEffectId, AudioBuffer | 'missing'>();
  const inflight = new Map<SoundEffectId, Promise<AudioBuffer | null>>();

  function ensureContext(): AudioContext | null {
    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;
    try {
      if (!ctx || ctx.state === 'closed') {
        ctx = new Ctor();
        noiseBuffer = null;
      }
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      return ctx;
    } catch {
      return null;
    }
  }

  function getNoiseBuffer(audioCtx: AudioContext): AudioBuffer {
    if (noiseBuffer && noiseBuffer.sampleRate === audioCtx.sampleRate) {
      return noiseBuffer;
    }
    const length = Math.max(1, Math.floor(audioCtx.sampleRate * 0.5));
    const buffer = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    // Deterministic LFSR-like retro white noise for crisp handheld percussion
    let seed = 0x1337beef;
    for (let i = 0; i < length; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      data[i] = (seed / 0xffffffff) * 2 - 1;
    }
    noiseBuffer = buffer;
    return buffer;
  }

  async function loadSample(id: SoundEffectId): Promise<AudioBuffer | null> {
    if (mode === 'synth') return null;
    const cached = sampleCache.get(id);
    if (cached === 'missing') return null;
    if (cached) return cached;
    const pending = inflight.get(id);
    if (pending) return pending;

    const audioCtx = ensureContext();
    if (!audioCtx || typeof fetch !== 'function') return null;
    const def = SLOPBOY_SOUND_BANK[id];
    const url = `${baseUrl}/${def.sampleFile}`;

    const promise = (async (): Promise<AudioBuffer | null> => {
      try {
        const response = await fetch(url, { cache: 'force-cache' });
        if (!response.ok) {
          sampleCache.set(id, 'missing');
          return null;
        }
        const raw = await response.arrayBuffer();
        const decoded = await audioCtx.decodeAudioData(raw);
        sampleCache.set(id, decoded);
        return decoded;
      } catch {
        sampleCache.set(id, 'missing');
        return null;
      } finally {
        inflight.delete(id);
      }
    })();

    inflight.set(id, promise);
    return promise;
  }

  function playSynthRecipe(
    audioCtx: AudioContext,
    def: SoundEffectDefinition,
    gainScale: number,
    pitch: number
  ): void {
    const baseTime = audioCtx.currentTime;
    const scale = gainScale / SFX_DEFAULT_GAIN;

    for (const step of def.synth) {
      const startTime = baseTime + (step.delayMs ?? 0) / 1000;
      const durSec = Math.max(0.01, step.durationMs / 1000);
      const stopTime = startTime + durSec;
      const stepGain = Math.min(SFX_MAX_GAIN, Math.max(0.005, step.gain * scale));

      const gainNode = audioCtx.createGain();
      gainNode.gain.setValueAtTime(0.0001, startTime);
      gainNode.gain.linearRampToValueAtTime(stepGain, startTime + Math.min(0.008, durSec * 0.2));
      gainNode.gain.exponentialRampToValueAtTime(0.0008, stopTime);

      let destination: AudioNode = audioCtx.destination;
      if (step.filterHz && typeof audioCtx.createBiquadFilter === 'function') {
        const filter = audioCtx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(Math.min(18000, step.filterHz * pitch), startTime);
        filter.connect(audioCtx.destination);
        destination = filter;
      }
      gainNode.connect(destination);

      if (step.wave === 'noise') {
        const src = audioCtx.createBufferSource();
        src.buffer = getNoiseBuffer(audioCtx);
        src.playbackRate.setValueAtTime(pitch, startTime);
        src.connect(gainNode);
        src.start(startTime);
        src.stop(stopTime + 0.01);
      } else {
        const osc = audioCtx.createOscillator();
        osc.type = step.wave;
        const startFreq = Math.min(16000, Math.max(25, step.freq * pitch));
        osc.frequency.setValueAtTime(startFreq, startTime);
        if (step.endFreq !== undefined) {
          const targetFreq = Math.min(16000, Math.max(25, step.endFreq * pitch));
          osc.frequency.exponentialRampToValueAtTime(targetFreq, stopTime);
        }
        osc.connect(gainNode);
        osc.start(startTime);
        osc.stop(stopTime + 0.01);
      }
    }
  }

  function playSampleBuffer(
    audioCtx: AudioContext,
    buffer: AudioBuffer,
    gainValue: number,
    pitch: number
  ): void {
    const src = audioCtx.createBufferSource();
    const gainNode = audioCtx.createGain();
    src.buffer = buffer;
    src.playbackRate.setValueAtTime(pitch, audioCtx.currentTime);
    gainNode.gain.setValueAtTime(gainValue, audioCtx.currentTime);
    src.connect(gainNode);
    gainNode.connect(audioCtx.destination);
    src.start();
  }

  return {
    playSfx(request: HostSfxRequest | SoundEffectId, opts?: HostSfxOptions): void {
      const id = typeof request === 'string' ? request : request.id;
      if (!isValidSoundEffectId(id)) return;
      const { gain, pitch } = clampSfxOptions(
        typeof request === 'string' ? opts : { gain: request.gain, pitch: request.pitch }
      );
      const audioCtx = ensureContext();
      if (!audioCtx) return;

      const def = SLOPBOY_SOUND_BANK[id];
      try {
        if (mode !== 'synth') {
          const cached = sampleCache.get(id);
          if (cached && cached !== 'missing') {
            playSampleBuffer(audioCtx, cached, gain, pitch);
            return;
          }
          if (cached !== 'missing') {
            // Kick off background fetch for next trigger; play synth immediately for zero latency
            void loadSample(id);
          }
          if (mode === 'samples') return;
        }
        playSynthRecipe(audioCtx, def, gain, pitch);
      } catch {
        // Never disrupt gameplay if autoplay policy blocks audio before first gesture
      }
    },

    playTone(tone: HostAudioTone): void {
      const audioCtx = ensureContext();
      if (!audioCtx) return;
      try {
        const osc = audioCtx.createOscillator();
        const gainNode = audioCtx.createGain();
        const now = audioCtx.currentTime;
        const durSec = Math.max(0.01, tone.durationMs / 1000);
        osc.type = tone.wave;
        osc.frequency.setValueAtTime(tone.freq, now);
        gainNode.gain.setValueAtTime(tone.gain, now);
        gainNode.gain.exponentialRampToValueAtTime(0.001, now + durSec);
        osc.connect(gainNode);
        gainNode.connect(audioCtx.destination);
        osc.start(now);
        osc.stop(now + durSec);
      } catch {
        // Ignore audio autoplay blocks until user gesture
      }
    },

    async preloadPack(ids: readonly SoundEffectId[] = SOUND_EFFECT_IDS): Promise<void> {
      if (mode === 'synth') return;
      await Promise.all(ids.map(id => loadSample(id)));
    },

    dispose(): void {
      sampleCache.clear();
      inflight.clear();
      noiseBuffer = null;
      if (ctx && ctx.state !== 'closed') {
        void ctx.close().catch(() => {});
      }
      ctx = null;
    },
  };
}
