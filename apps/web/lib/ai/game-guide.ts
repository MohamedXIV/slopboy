import {V2_DEVICE_1000, getV2HardwareProfile, listV2HardwareProfiles} from '../../../../packages/hardware/src/v2.ts';
import {describeDeviceOutput} from '../../../../packages/cartridge/src/agent-templates.ts';
import {ENGINE_REGISTRY} from '../../../../packages/cartridge/src/engine-registry.ts';
import {SAVE_AUTHORING_CONTRACT,SAVE_AUTHORING_GUIDELINES} from '../../../../packages/cartridge/src/save-authoring.ts';
import {SOUND_EFFECT_IDS, describeSoundBankForGuide} from '../../../../packages/runtime/src/sound-bank.ts';

/** Public documentation contract. No account details, experimental features or secrets. */
export const GAME_GUIDE_VERSION = 1;
export const GAME_IMPORT_PATH = '/import';
export const GAME_GUIDE_PATH = '/ai/game-guide/v1.md';
export const GAME_GUIDE_JSON_PATH = '/ai/game-guide/v1.json';

export function getGameGuideContract(deviceProfile = V2_DEVICE_1000.id) {
  const selectedDevice = getV2HardwareProfile(deviceProfile);
  if (!selectedDevice) throw new Error(`Unknown Slopboy device profile "${deviceProfile}"`);
  return {
    schemaVersion: GAME_GUIDE_VERSION,
    title: 'Slopboy AI game authoring guide',
    device: {
      id: selectedDevice.id,
      revision: selectedDevice.revision,
      display: selectedDevice.display,
      inputs: selectedDevice.inputs,
    },
    devices: listV2HardwareProfiles().map(profile => ({
      id: profile.id,
      revision: profile.revision,
      display: profile.display,
      inputs: profile.inputs,
    })),
    engines: Object.values(ENGINE_REGISTRY).map(engine => ({
      id: engine.id,
      name: engine.name,
      version: engine.version,
      status: engine.status,
      runtimeKind: engine.runtimeKind,
      availability: engine.availability,
      supportedDeviceProfiles: engine.supportedDeviceProfiles,
      templateDeviceProfiles: engine.templateDeviceProfiles,
      adapterProtocol: engine.adapterProtocol,
      allowedImports: engine.allowedImports,
    })),
    defaultEngineCandidate: 'kaplay',
    entrypoint: 'src/game.ts',
    manifestSchemaVersion: 1,
    genreRequired: false,
    mediaPolicy: {visuals: 'procedural', audio: 'procedural', assetUploads: false},
    soundBank: {
      playSfx: true,
      playTone: true,
      count: SOUND_EFFECT_IDS.length,
      ids: [...SOUND_EFFECT_IDS],
    },
    publishAutomatically: false,
    saveAuthoring: SAVE_AUTHORING_CONTRACT,
    delivery: {
      sourcePath: 'src/game.ts',
      dashboardPath: GAME_IMPORT_PATH,
      importPath: GAME_IMPORT_PATH,
      currentMethod: 'copy-source-manually',
      draftSaveRequiresVerifiedAccount: true,
      autoFilledImportAvailable: false,
      playablePreviewAvailable: false,
      versionPolicy: 'append-only-private-revisions-with-server-issued-identities',
    },
    instructionsSource: 'packages/cartridge/src/agent-templates.ts',
    validationSource: 'packages/cartridge/src/manifest-v2.ts',
    authoringWorkflow: 'source generation → private source draft → isolated build/sandbox gates → owner preview → explicit sharing/review',
  } as const;
}

export function getGameGuideMarkdown(deviceProfile = V2_DEVICE_1000.id): string {
  const guide = getGameGuideContract(deviceProfile);
  const selectedDevice = getV2HardwareProfile(guide.device.id)!;
  const engineRows = guide.engines.map(engine =>
    `| \`${engine.id}\` | \`${engine.version}\` | ${engine.status} | ${engine.availability.template} | ${engine.availability.privateBuild} | ${engine.availability.ownerPreview} | ${engine.availability.publicPublish} | ${engine.supportedDeviceProfiles.join(', ') || 'none'} | ${engine.templateDeviceProfiles.join(', ') || 'none'} | ${engine.allowedImports.map(name => `\`${name}\``).join(', ')} |` 
  ).join('\n');

  return `# Slopboy game guide for ChatGPT, Claude and other AI assistants

Version: **v${guide.schemaVersion}** · Public reference for source generation, not an authenticated connector.

## Start with the player's idea (and leave room to invent)

The player may describe a game in any language and **does not need to know the Genre**. Genre is optional. If absent, infer a suitable feel and game loop from the idea; ask only essential clarifying questions, or make modest, clearly stated assumptions. Do not gate generation on genre selection.

Slopboy is an imaginary handheld console, so treat the hardware and security rules below as the **only hard boundaries**, and treat everything else as an open creative playground. Surprise the player with original mechanics, genre hybrids, tactile toys, atmospheric micro-adventures, or tight arcade loops. Prefer a complete, fun-to-test experience with clear controls, feedback, and a quick restart path over overambitious scope. Ask about sharing only when the player wants to publish or invite friends.

## Target device: ${guide.device.id}

- Device profile: \`${guide.device.id}\`, revision \`${guide.device.revision}\`.
- Logical screen: **${guide.device.display.width} × ${guide.device.display.height}** pixels, aspect ratio **${describeDeviceOutput(selectedDevice).aspectRatio}**.
- Display output: **${guide.device.display.indexedColors} indexed colors**. Render within this logical frame and quantize the final display output; palette cosmetics do not increase color count.
- Physical inputs: ${guide.device.inputs.map(input => `\`${input}\``).join(', ')}. Explain the mapping to the player.
- Do **not** invent hardware CPU/RAM/ROM capacity, FPS, audio voices, save capacity, or cartridge size limits. Service/build quotas are different from fantasy hardware.
- The manual import v1 workflow currently targets the default device above. Active device discovery is available through MCP (\`list_supported_devices\`, \`get_device_specs\`); never select a concept device or assume a listed device has a maintained template.

## Engine registry: exact pinned versions and honest readiness

| Engine ID | Version | Status | Template | Private build | Owner preview | Public publish | Runtime-supported profiles | Template-supported profiles | Allowed source imports |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
${engineRows}

\`kaplay\` has a maintained starter and private source build, but owner preview is currently blocked pending module-linking/runtime acceptance; public publishing is separately blocked. \`phaser\` and \`pixi\` are planned and cannot be selected for authoring yet; \`pixel-v1\` is legacy compatibility only. Do not promise a playable preview or choose a planned engine as if its adapter were ready. Engine selection follows game needs and the availability matrix above; Genre never hard-locks an engine.

## Built-in Sound Bank & procedural audio

KAPLAY cartridges receive an optional host audio bridge (\`host?.audio\`) mediated safely outside the sandbox:

- \`host?.audio?.playSfx(id, { gain?, pitch? })\`: triggers one of **${guide.soundBank.count} named sound effects** from Slopboy's hybrid sound bank (plays CC0 samples when installed on the host, with an instant multi-layer Web Audio synth fallback). Optional \`gain\` is bounded to \`(0, 0.5]\` and \`pitch\` to \`[0.5, 2.0]\` — ideal for pitch-scaling combos or adding organic variation.
- \`host?.audio?.playTone({ freq, durationMs, wave?, gain? })\`: synthesizes a custom procedural note (\`square\`, \`triangle\`, \`sine\`, or \`sawtooth\`) for original melodies, chiptune loops, or ambient cues.

Available Sound Bank IDs:
${describeSoundBankForGuide()}

## Visual craft & game feel on ${guide.device.display.width} × ${guide.device.display.height} (inspiration, not rigid rules)

These are creative starting points — feel free to bend or break them whenever your game calls for a distinct personality:

- **Indexed-color storytelling:** Use the selected device's ${guide.device.display.indexedColors} indexed colors deliberately. A clear luminance hierarchy helps preserve readability, but you can invert it for dark atmospheric caves, stark silhouettes, procedural dithering, or bold minimalist typography.
- **Readable tiny art:** Keep key interactive sprites chunky and readable (around \`8×8\` pixels or larger), keep \`crisp: true\`, and keep any HUD compact so it never crowds the playfield.
- **Tactile polish:** A complete flow (\`title → playing → paused (START) → gameover/win\` with instant \`A\`/\`START\` restart), clamped \`dt\` (\`Math.min(k.dt(), 0.05)\`), edge-triggered button checks, and small game-feel touches — coyote time, input buffering, brief hit-stop, light \`k.shake()\`, pixel particle bursts, or rising \`playSfx\` pitch on combos — make tiny games feel alive.

## Authoring contract

1. Create a Slopboy cartridge source module, **not** an \`index.html\` / standalone website, custom DOM shell, CDN script, or random package install.
2. For a KAPLAY-based first draft, use the exact **\`kaplay@${ENGINE_REGISTRY.kaplay.version}\`** template from \`get_game_template\` / \`packages/cartridge/src/agent-templates.ts\`. Keep its default-exported setup function and host-provided canvas/context; use the real pinned API, never invent lifecycle methods.
3. Produce \`src/game.ts\` and a \`manifest.json\` with \`schemaVersion: ${guide.manifestSchemaVersion}\`, \`deviceProfile: "${guide.device.id}"\`, \`engine: { id, version, adapterProtocol }\`, \`entrypoint: "${guide.entrypoint}"\`, and \`assets: []\` for this source-only workflow. Required \`gameId\` and \`revisionId\` are **distinct server-issued UUIDs**, not generated from the game's name and not a client-selected identity. Treat locally generated test IDs as non-authoritative placeholders until the server creates the actual draft.
4. Restrict imports to the selected engine's exact allowlist. No \`fetch\`, \`XMLHttpRequest\`, \`WebSocket\`, \`window\`, \`document\`, \`localStorage\`, workers, \`eval\`, dynamic imports, remote URLs, or direct backend/secret access. Use the host input/storage/audio lifecycle only where the selected maintained template supports it.
5. Generate backgrounds, sprites, effects, music and sound procedurally from code (using \`host?.audio?.playSfx\` / \`playTone\` when targeting KAPLAY). Keep the project source-only: no image/audio files, sample packs, or embedded encoded media. Use documented engine and host APIs for drawing and audio. If the selected template has no supported audio API, leave it silent and say why.
6. Explain how to run the real source/manifest validation. If no tooling was run, say **"not validated"**. Do not claim a build, safe preview, account connection, private upload or published game succeeded without corresponding evidence.

## Save capabilities and persistence

${SAVE_AUTHORING_GUIDELINES.map(line=>'- '+line).join('\n')}

## How to deliver the generated game

- Return the proposed title, two-sentence gameplay explanation, controls, pinned engine choice/status, and the **complete \`src/game.ts\` source** in one clearly labelled \`typescript\` code block. Include a matching draft manifest only if the receiving workflow requires it; never fabricate authenticated server IDs. Give the player clear instructions for what to copy and what to do next.
- Link to [Open Slopboy Import](${guide.delivery.importPath}) on the same origin as this guide. A link alone does not transfer or prefill the source. Offer a **Copy source** action if the AI client supports it. Ask the player to copy only the complete game module, use **Paste from Clipboard** or paste manually, and select **Check source**. Checking and saving require a verified Slopboy account. Sign in in a separate tab to keep the editor open, then return to the form.
- After source checks pass, select **Save private draft**. Wait for Slopboy to confirm the game and revision IDs. For this workflow Slopboy builds the manifest from the pinned KAPLAY template. The form accepts one TypeScript or JavaScript source module and needs no separate manifest.
- Do not put source code in URL query strings, fragments, analytics or browser storage. Do not invent a prefilled Slopboy import URL, token, API or authorization flow.
- To revise a game, give the entire replacement file and a short change summary. In Slopboy open **Dashboard → My Games → Manage → Version History**, load the version you want and **save as a new private revision**. Earlier versions stay unchanged.
- Saving a private draft does **not** make it runnable. Isolated builds and safe previews depend on #31, #32, #33 and #4; sharing with friends depends on explicit permissions, and public listing depends on human review.
- The separate **legacy Creator Kit v0.1** uses \`creations/<slug>/manifest.json\`, \`GameModule\` and \`pnpm creator:*\` commands. Its manifest/API is **not interchangeable** with this V2 framework cartridge format. See \`docs/creator-kit.md\` for that local-only compatibility workflow.

## Official, versioned source-of-truth references

- \`packages/hardware/src/v2.ts\` — display and inputs.
- \`packages/cartridge/src/engine-registry.ts\` — pinned engines and status.
- \`packages/cartridge/src/agent-templates.ts\` — maintained framework starter and coding instructions.
- \`packages/runtime/src/sound-bank.ts\` — built-in 28-SFX hybrid sound bank and procedural audio bridge.
- \`packages/cartridge/src/manifest-v2.ts\` — V2 manifest and source validation.
- \`docs/architecture/adr-004-approved-game-frameworks.md\` — engine decisions.
- \`docs/architecture/adr-005-manual-source-ingestion.md\` — private source-only draft safety boundary.
- \`docs/architecture/adr-006-game-save-management.md\` — save capability and compatibility contract.

Machine-readable version: \`${GAME_GUIDE_JSON_PATH}\`. This page is a specification; it does **not** perform OAuth, MCP submission, source upload, code execution or publication.
`;
}
