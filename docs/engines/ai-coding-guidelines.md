# Slopboy Game Creation Guidelines for AI Coding Agents

**Authoritative companion:** [authoring-v2.md](./authoring-v2.md).

This document is intentionally device-neutral. The canonical hardware, engine and manifest definitions live in source code and must be read from the current checkout:

- `packages/hardware/src/v2.ts` — device profiles, logical display, indexed colors and controls.
- `packages/cartridge/src/engine-registry.ts` — engine identity, pinned versions, runtime kind and stage-by-stage availability.
- `packages/cartridge/src/manifest-v2.ts` — cartridge manifest validation.
- `packages/cartridge/src/agent-templates.ts` — maintained templates, capability discovery and authoring instructions.

Do not copy a device's resolution, palette size, controls, engine version or support status into a generic prompt. Generate those details from the selected registry entries.

## Non-negotiable security rules

1. Cartridges are source modules inside the Slopboy cartridge contract, not standalone HTML pages or websites.
2. Use only the exact engine version and imports declared in the engine registry. A listed or planned engine is not necessarily available for authoring.
3. No remote imports, CDN scripts, arbitrary npm packages, network APIs, direct browser storage, DOM access, workers, dynamic imports, `eval` or `Function`.
4. Do not execute untrusted source during validation or transpilation. A deterministic build is not a security sandbox.
5. Use only documented host input, storage, audio and lifecycle APIs supported by the selected adapter. Do not invent methods or assume KAPLAY-specific APIs apply to Phaser, PixiJS or future renderers.
6. Keep the device profile separate from the engine. A device profile existing in the hardware registry does not prove a matching authoring template, build path or output pipeline exists.
7. Preserve the legacy `pixel-v1` compatibility lane and existing saves. Do not migrate or delete old games implicitly.
8. Preview and publishing are separate gates. Never claim a game is playable or public from source validation alone.

## Current availability

| Engine | Version | Runtime kind | Template | Private build | Owner preview | Public publish |
| --- | --- | --- | --- | --- | --- | --- |
| KAPLAY | `3001.0.19` | Game framework | Ready (all four profiles) | Ready | Blocked pending browser acceptance | Blocked |
| Phaser 4 | `4.2.1` | Game framework | Planned | Planned | Planned | Blocked |
| PixiJS 8 | `8.21.0` | Renderer; gameplay kit required | Planned | Planned | Planned | Blocked |
| Pixel V1 | `0.1.0` | Legacy runtime | Legacy only | Legacy only | Legacy only | Legacy only |

Three.js is a possible future renderer, **not a registered or selectable Slopboy engine**. Do not invent a pinned version, template or adapter. It can be evaluated after the host rendering and gameplay-kit contracts are ready.

## Authoring workflow

`idea → device/engine negotiation → maintained template → source validation → deterministic immutable build → isolated owner preview → independent review/release gate`

When a stage is unavailable, say which stage is blocked and return actionable diagnostics. Never fabricate game IDs, revision IDs, imports, preview links, saves, uploads or publication results.

For the full extension checklist and agent behavior, read [authoring-v2.md](./authoring-v2.md).
