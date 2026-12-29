# Slopboy Hybrid Sound Bank (`@slopboy/runtime/sound-bank`)

Slopboy keeps every game cartridge inside an opaque-origin sandbox iframe with strict CSP (`default-src 'none'`, `connect-src 'none'`, `media-src 'none'`). Instead of fetching or decoding audio inside untrusted game code, cartridges send lightweight named SFX requests over the **Host-Mediated Audio Bridge**.

## Two-Layer Hybrid Playback
1. **Optional CC0 Sample Packs (`/audio/packs/default/*.ogg`)**: When CC0 `.ogg` audio files (such as Kenney.nl audio packs) are placed in `apps/web/public/audio/packs/default/`, the Host player decodes and caches them into Web Audio `AudioBuffer`s for rich sample-based playback (with pitch scaling and offline PWA support).
2. **Built-in Multi-Layer Web Audio Synth (Instant Fallback)**: Every one of the 28 canonical SFX has a tuned multi-layer Web Audio recipe (oscillators, pitch sweeps, low-pass filtered white-noise percussion/explosions, chords, and chiptune arpeggios). If a sample file is not installed or unavailable offline, the synth plays instantaneously with zero latency and zero errors.

## Calling from KAPLAY Cartridges
Inside a KAPLAY cartridge (`export default function start(kaplay, canvas, host)`):

```ts
// Trigger a named SFX from the Slopboy Sound Bank
host?.audio?.playSfx?.('coin');

// Optional pitch (0.5..2.0) and gain (0.01..0.5) variation for combos
host?.audio?.playSfx?.('coin', { pitch: 1.15, gain: 0.3 });

// Raw procedural tone remains supported
host?.audio?.playTone?.(660, 80, 'square', 0.2);
```

## Security & Rate-Limiting
- Unknown or spoofed SFX IDs are rejected by `KaplayEngineAdapter` before reaching the Host audio engine.
- `gain` is strictly bounded to `(0, 0.5]` and `pitch` to `[0.5, 2.0]`.
- Both `audio` and `sfx` messages share the adapter's anti-flood interval guard (`KAPLAY_DEFAULT_MIN_AUDIO_INTERVAL_MS`).
- Host mute state (`HostSession.setMuted(true)`) silences both `playTone` and `playSfx`.
