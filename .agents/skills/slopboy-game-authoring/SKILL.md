---
name: slopboy-game-authoring
description: Author and validate Slopboy cartridges using the live device and engine registries, version-pinned templates, and the secure build/preview lifecycle.
---

# Slopboy Game Authoring

Before generating or changing a Slopboy game:

1. Read `docs/engines/ai-coding-guidelines.md` and `docs/engines/authoring-v2.md`.
2. Inspect `packages/cartridge/src/engine-registry.ts` and `packages/hardware/src/v2.ts`; never copy stale device or engine data from a previous prompt.
3. Read the selected engine's maintained starter from `packages/cartridge/src/agent-templates.ts`. Use only an engine whose `availability.template` is `ready` (or an explicitly requested legacy compatibility lane).
4. Verify that the selected device has a maintained template and output path. A hardware profile existing in the registry does not mean it is authorable.
5. Generate a manifest with the exact engine ID, pinned version, adapter protocol, device profile and entrypoint. Do not invent server-issued game/revision identities.
6. Use only the selected engine's allowlisted imports. No CDN, arbitrary npm dependency, remote asset, dynamic import, DOM, network API, worker or dynamic code evaluation.
7. Run source validation and deterministic build checks. Never execute untrusted source in the authoring process.
8. Treat `privateBuild`, `ownerPreview` and `publicPublish` as separate gates. Never claim preview or publication succeeded based only on a valid source file.
9. If an engine is planned, explain that it is not selectable. Recommend a supported alternative and reduce scope rather than fabricating APIs.
10. Keep device resolution, color count and controls dynamic from the selected hardware profile. Do not assume 160×144/4 colors outside Slopboy 1000.

## Current readiness

- KAPLAY 3001.0.19: maintained starter templates and private build available for all four registered profiles; static local-module linker implemented; owner preview remains gated pending real-browser acceptance; public publish blocked.
- Phaser 4.2.1: planned.
- PixiJS 8.21.0: planned renderer; gameplay kit required.
- pixel-v1: legacy compatibility only.

For a new engine, implement and test its adapter, import resolver, host lifecycle, output conversion and sandbox behavior before exposing its template. Three.js is a future evaluation candidate only; it has no registered version or selectable adapter yet.
