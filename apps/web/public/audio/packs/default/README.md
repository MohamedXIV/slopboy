# Slopboy Default CC0 Audio Sample Pack Directory

Place optional **CC0 (Public Domain)** `.ogg` sound effect files in this folder to upgrade Slopboy's Hybrid Sound Engine from built-in Web Audio synthesis to sample-based audio with zero code changes.

Any missing file automatically falls back to Slopboy's built-in multi-layer Web Audio synthesizer (`packages/runtime/src/sound-bank.ts`).

## Recommended Free CC0 Sources
- **Kenney.nl Audio Packs (CC0)**: Digital Audio, Impact Sounds, RPG Audio, Sci-Fi Sounds, Interface Sounds, Music Jingles
- **OpenGameArt.org (CC0)** / **Freesound.org (CC0 filter)**

## Expected Filenames (28 Named SFX)
- **Movement**: `jump.ogg`, `double_jump.ogg`, `dash.ogg`, `land.ogg`, `step.ogg`, `swim.ogg`
- **Combat**: `laser.ogg`, `shoot.ogg`, `sword.ogg`, `hit.ogg`, `hurt.ogg`, `shield.ogg`, `explosion.ogg`, `boss_warn.ogg`
- **Pickups**: `coin.ogg`, `gem.ogg`, `powerup.ogg`, `heal.ogg`, `key.ogg`, `chest.ogg`, `checkpoint.ogg`, `level_up.ogg`
- **UI**: `ui_move.ogg`, `ui_select.ogg`, `ui_back.ogg`, `pause.ogg`
- **Jingles**: `win.ogg`, `gameover.ogg`
