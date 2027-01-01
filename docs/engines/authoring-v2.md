# Slopboy AI authoring contract (v2)

This document is the platform-neutral authoring policy for ChatGPT, Claude, Gemini and other coding agents. The canonical machine-readable engine and hardware definitions live in:

- `packages/cartridge/src/engine-registry.ts`
- `packages/hardware/src/v2.ts`
- `packages/cartridge/src/manifest-v2.ts`
- `packages/cartridge/src/agent-templates.ts`

Do not duplicate those registries in prompts, skills, pages or connectors. Read the current registry and generate device/engine-specific instructions from it.

## 1. Keep the axes independent

A cartridge declares three independent choices:

1. **Device profile** — logical width, height, indexed color count, aspect ratio and physical controls. Each engine declares runtime-compatible profiles in `supportedDeviceProfiles` and authoring-template targets in `templateDeviceProfiles`.
2. **Engine/runtime** — a pinned framework or renderer adapter and exact version.
3. **Rendering mode** — 2D, 3D or hybrid implementation details supported by that adapter.

Never infer a device from an engine. Never bind Phaser, KAPLAY, PixiJS or Three.js to a particular device generation. The final logical framebuffer is adapted to the target device output by the host pipeline.

A renderer is not automatically a game framework. PixiJS and Three.js need a Slopboy-owned gameplay/lifecycle kit before they can be treated as complete game-authoring targets.

## 2. Readiness is a stage matrix, not a marketing label

Use the registry's `availability` matrix:

- `template`: can an agent receive a maintained starter?
- `privateBuild`: can the server validate and produce the deterministic private artifact?
- `ownerPreview`: can the exact artifact boot in the isolated owner sandbox?
- `publicPublish`: has the separate public security/release gate passed?

A registered engine is not necessarily selectable. A generated source file is not necessarily buildable. A successful build is not proof of sandbox safety. An owner preview is not public publishing approval.

Current truth:
- **KAPLAY 3001.0.19** — runtime output and maintained AI starter templates support all four registered profiles (1000/Pocket/Wide/Fold). Private builds use an AST-based static import linker to the pinned local engine module. Owner preview remains gated until the linked-module path passes real-browser acceptance; public publishing remains blocked.
- **Phaser 4.2.1** — planned; not a valid authoring or import target yet.
- **PixiJS 8.21.0** — planned renderer; needs a Slopboy gameplay kit and adapter.
- **pixel-v1** — legacy compatibility only; preserve existing curated games and saves.

Do not recommend a planned engine as an executable choice. It may be described as a future option, clearly labelled as such.

## 3. Device profiles are data

Read device profiles from `packages/hardware/src/v2.ts`. Do not hardcode 160×144, four colors, or one control layout in generic instructions. Include the selected profile's exact revision, logical display, indexed colors and controls in generated instructions and manifests.

A profile may exist in the hardware catalogue before it has a maintained authoring template or output pipeline. In that case, show it as a profile/roadmap item, not as a supported target. Never fabricate CPU, RAM, ROM, FPS, audio voice or save-size limits.

## 4. Cartridge and engine contract

- Produce a Slopboy cartridge module and manifest, not a standalone HTML page or independent website.
- Pin the exact engine version and adapter protocol in the manifest.
- Import only the selected engine's exact registry allowlist and the documented Slopboy SDK.
- No CDN scripts, remote module URLs, arbitrary npm packages, dynamic imports, network APIs, DOM access, workers, `eval` or `Function`.
- Use host-owned input, save, audio and lifecycle contracts where supported by the selected adapter.
- Do not invent lifecycle methods or host APIs. Use the maintained template and current source definitions.
- Multi-file assets are not implicitly supported by the single-file authoring flow. Do not work around this by embedding remote assets.

## 5. Build, preview and publish are separate

The intended pipeline is:

`idea → device/engine negotiation → maintained template → source validation → deterministic immutable build → isolated owner preview → independent review/release gate`

Preview and publishing must consume the same immutable artifact. Do not execute source during validation or transpilation. Do not weaken iframe CSP or claim that a framework makes user code trusted.

When a stage is blocked, return the actual stage and actionable diagnostics. Never tell the user that a game was saved, playable, shared or published unless the corresponding service confirms it.

## 6. AI interaction rules

- Let the player describe the idea naturally; genre is optional.
- Recommend from currently authorable engines only. If the best conceptual fit is planned, explain the limitation and adapt the initial scope to a supported engine.
- Ask for a target device only when more than one authorable device profile is available. Otherwise state the current target clearly.
- Keep the source complete and copyable; do not fabricate automatic imports, preview URLs or server-issued identities.
- Prefer a small, coherent, playable loop with controls, feedback, restart and accessible readability over an oversized design.

## 7. Extension checklist for new engines

Before making an engine selectable, add and verify:

1. Pinned local runtime package and license notice.
2. Dedicated adapter implementing the engine-neutral lifecycle and cleanup.
3. Typed host input/save/audio/render bridge.
4. Import resolver/bundler allowlist with deterministic digests and offline runtime.
5. Device output conversion, including indexed-color quantization before optional LCD/CRT effects.
6. Hostile-code and CSP tests; browser tests in Chromium and WebKit.
7. Template, diagnostics and agent instructions generated from the same registry.
8. Studio display of engine/version/device and stage-specific readiness.

A new engine must not require hardcoded branching in every Studio page. Add it to the registry and adapter pipeline, then let the shared UI and agent tooling consume that metadata.
