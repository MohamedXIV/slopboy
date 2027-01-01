import {SAVE_AUTHORING_GUIDELINES} from './save-authoring.ts';
/**
 * AI-Facing Engine Templates, Coding Instructions, and MCP Capability Discovery.
 *
 * Supports ChatGPT, Claude, and autonomous agents generating Slopboy cartridges.
 * - Provides version-pinned, validated templates for approved game engines (KAPLAY, Pixel-V1, Phaser 4, PixiJS 8).
 * - Implements MCP capability discovery tools (list_supported_engines, get_engine_capabilities, get_game_template).
 * - Implements recommendation-based engine selection (not hard-bound).
 * - Generates actionable diagnostics for AST and manifest violations to enable agent iteration.
 * - Demonstrates engine version pinning and no external runtime fetches.
 */

import ts from 'typescript';
import {
  ENGINE_REGISTRY,
  getEngineDescriptor,
  getEngineRegistry,
  type EngineDescriptor,
  type EngineId,
  type EngineStatus,
  type EngineCapabilities,
} from './engine-registry.ts';
import {
  validateManifestV2,
  type CartridgeManifestV2,
  type ManifestAssetDeclaration,
  ManifestError,
} from './manifest-v2.ts';
import { V2_DEVICE_1000, V2_DEVICE_SHOWCASE, getV2HardwareProfile, type V2HardwareProfile } from '../../hardware/src/v2.ts';
import { describeSoundBankForGuide } from '../../runtime/src/sound-bank.ts';

/** Device metadata shared by discovery and AI-facing instructions. */
export function describeDeviceOutput(profile: V2HardwareProfile) {
  const {width, height, indexedColors: colors} = profile.display;
  let a = width, b = height;
  while (b !== 0) { const remainder = a % b; a = b; b = remainder; }
  return {width, height, colors, aspectRatio: `${width / a}:${height / a}`};
}

function resolveDeviceProfile(id = V2_DEVICE_1000.id): Readonly<V2HardwareProfile> {
  const profile = getV2HardwareProfile(id);
  if (!profile) throw new Error('Unknown deviceProfile');
  return profile;
}

export interface AgentDiagnostic {
  readonly severity: 'error' | 'warning' | 'info';
  readonly code: string;
  readonly message: string;
  readonly line?: number;
  readonly column?: number;
  readonly file?: string;
  readonly suggestedFix?: string;
}

export interface EngineRecommendation {
  readonly recommendedEngine: EngineId;
  readonly engineName: string;
  readonly rationale: string;
  readonly alternatives: readonly {
    readonly engineId: EngineId;
    readonly engineName: string;
    readonly rationale: string;
  }[];
}

export interface SupportedEngineInfo {
  readonly id: EngineId;
  readonly name: string;
  readonly version: string;
  readonly adapterProtocol: number;
  readonly status: EngineStatus;
  readonly availability: EngineDescriptor['availability'];
  readonly runtimeKind: EngineDescriptor['runtimeKind'];
  readonly supportedDeviceProfiles: readonly string[];
  readonly templateDeviceProfiles: readonly string[];
  readonly isProductionReady: boolean;
  readonly description: string;
  readonly allowedImports: readonly string[];
  readonly entrypointExtensions: readonly string[];
  readonly capabilities: EngineCapabilities;
  readonly recommendedFor: readonly string[];
  readonly deviceOutput: {
    readonly width: number;
    readonly height: number;
    readonly colors: number;
    readonly aspectRatio: string;
  };
}

export interface EngineCapabilitiesInfo {
  readonly engine: EngineDescriptor;
  readonly hardwareConstraints: {
    readonly width: number;
    readonly height: number;
    readonly colors: number;
    readonly aspectRatio: string;
    readonly buttons: readonly string[];
  };
  readonly allowedImports: readonly string[];
  readonly forbiddenApis: readonly string[];
  readonly entrypointRequirement: string;
  readonly saveProtocol: string;
  readonly bestFor: readonly string[];
  readonly guidelines: string;
}

export interface GameTemplateResult {
  readonly engineId: EngineId;
  readonly engineVersion: string;
  readonly deviceProfile: string;
  readonly manifest: CartridgeManifestV2;
  readonly files: Record<string, string>;
  readonly licenseNotice: string;
  readonly instructions: string;
}

export interface ValidationReport {
  readonly valid: boolean;
  readonly engineId: string;
  readonly diagnostics: readonly AgentDiagnostic[];
  readonly errorCount: number;
  readonly warningCount: number;
  readonly summary: string;
}

const FORBIDDEN_IDENTIFIERS_INFO: Record<string, { code: string; desc: string; fix: string }> = {
  fetch: {
    code: 'NETWORK_ACCESS_FORBIDDEN',
    desc: "Access to 'fetch' is forbidden. Cartridges cannot make network calls.",
    fix: 'Remove network requests. Slopboy cartridges run offline-first; use in-memory state or host storage.',
  },
  XMLHttpRequest: {
    code: 'NETWORK_ACCESS_FORBIDDEN',
    desc: "Access to 'XMLHttpRequest' is forbidden. Cartridges cannot make network calls.",
    fix: 'Remove network requests. Slopboy cartridges run offline-first.',
  },
  WebSocket: {
    code: 'NETWORK_ACCESS_FORBIDDEN',
    desc: "Access to 'WebSocket' is forbidden. Network connections are not permitted.",
    fix: 'Remove WebSocket connections. Multiplayer is not supported in cartridge sandboxes.',
  },
  window: {
    code: 'DOM_ACCESS_FORBIDDEN',
    desc: "Direct access to 'window' is forbidden. Cartridges run in an isolated execution sandbox.",
    fix: "Use the engine's built-in drawing, input, and lifecycle APIs instead of window methods.",
  },
  document: {
    code: 'DOM_ACCESS_FORBIDDEN',
    desc: "Direct access to 'document' is forbidden. Cartridges cannot manipulate the DOM shell.",
    fix: "Use the engine's canvas rendering APIs. All graphics must render inside the selected device's logical canvas.",
  },
  globalThis: {
    code: 'GLOBAL_ACCESS_FORBIDDEN',
    desc: "Direct access to 'globalThis' is forbidden to prevent sandbox escape.",
    fix: 'Keep state within module scope or passed context objects.',
  },
  self: {
    code: 'GLOBAL_ACCESS_FORBIDDEN',
    desc: "Direct access to 'self' is forbidden.",
    fix: 'Keep state within module scope.',
  },
  localStorage: {
    code: 'DIRECT_STORAGE_FORBIDDEN',
    desc: "Direct access to 'localStorage' is forbidden. Storage is isolated per cartridge.",
    fix: 'Use the Host Storage API (hostContext.storage.save/load or ctx.storage.save/load).',
  },
  sessionStorage: {
    code: 'DIRECT_STORAGE_FORBIDDEN',
    desc: "Direct access to 'sessionStorage' is forbidden.",
    fix: 'Use in-memory state or the Host Storage API.',
  },
  Worker: {
    code: 'WORKER_FORBIDDEN',
    desc: "Spawning 'Worker' threads is forbidden inside cartridges.",
    fix: 'Perform computations synchronously within the game update loop.',
  },
  SharedWorker: {
    code: 'WORKER_FORBIDDEN',
    desc: "Spawning 'SharedWorker' threads is forbidden inside cartridges.",
    fix: 'Perform computations synchronously within the game update loop.',
  },
  importScripts: {
    code: 'DYNAMIC_SCRIPT_FORBIDDEN',
    desc: "Dynamic 'importScripts' is forbidden.",
    fix: 'Declare all code in local source files.',
  },
  eval: {
    code: 'DYNAMIC_CODE_FORBIDDEN',
    desc: "Using 'eval()' is strictly forbidden for security.",
    fix: 'Write static TypeScript/JavaScript logic without dynamic evaluation.',
  },
  Function: {
    code: 'DYNAMIC_CODE_FORBIDDEN',
    desc: "Using 'Function()' constructor is strictly forbidden.",
    fix: 'Write static functions instead of dynamic string evaluation.',
  },
  navigator: {
    code: 'NAVIGATOR_FORBIDDEN',
    desc: "Direct access to 'navigator' is forbidden.",
    fix: "Inputs and audio are managed by the host. Do not query navigator APIs.",
  },
  location: {
    code: 'LOCATION_FORBIDDEN',
    desc: "Direct access to 'location' is forbidden.",
    fix: 'Cartridges cannot navigate the parent page or inspect URL parameters.',
  },
  process: {
    code: 'NODE_API_FORBIDDEN',
    desc: "Node.js 'process' global is unavailable in the browser sandbox.",
    fix: 'Remove process references. Cartridges run in the browser client.',
  },
  require: {
    code: 'COMMONJS_FORBIDDEN',
    desc: "CommonJS 'require' is forbidden. Use ES Module syntax.",
    fix: "Replace 'require(...)' with standard 'import ... from ...'.",
  },
  Deno: {
    code: 'RUNTIME_API_FORBIDDEN',
    desc: "'Deno' runtime global is unavailable.",
    fix: 'Remove Deno-specific code.',
  },
  Bun: {
    code: 'RUNTIME_API_FORBIDDEN',
    desc: "'Bun' runtime global is unavailable.",
    fix: 'Remove Bun-specific code.',
  },
};

export const KAPLAY_LICENSE_NOTICE = `/*
 * KAPLAY Engine (https://kaplayjs.com/)
 * MIT License - Copyright (c) 2024 KAPLAY developers
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 */`;

export const KAPLAY_STARTER_SOURCE = `${KAPLAY_LICENSE_NOTICE}
import kaplay from 'kaplay';

export interface HostStorage {
  load(): string | null;
  save(value: string): void;
  erase(): void;
}

export interface HostAudio {
  playTone(tone: { freq: number; durationMs: number; wave?: 'square' | 'triangle' | 'sine' | 'sawtooth'; gain?: number }): void;
  playSfx(id: string, options?: { gain?: number; pitch?: number }): void;
}

export interface GameHostContext {
  storage?: HostStorage;
  audio?: HostAudio;
}

/**
 * Slopboy Arcade Starter (KAPLAY 3001.0.19)
 *
 * Virtual Hardware Constraints:
 * - Logical Display: 160x144 pixels.
 * - Indexed Colors: 4 shades [Shade 0 BG: (220, 233, 177), Shade 1 Light: (170, 194, 130), Shade 2 Dark: (100, 132, 104), Shade 3 Ink: (40, 72, 62)].
 * - Controls: UP, DOWN, LEFT, RIGHT, A (Jump/Action), B (Secondary), START, SELECT.
 * - Audio: host?.audio?.playSfx('coin' | 'jump' | 'dash' | ...) and host?.audio?.playTone(...).
 * - No DOM access (window/document), no network (fetch/WebSocket).
 */
export default function createGame(kInit: typeof kaplay, canvas: HTMLCanvasElement, host?: GameHostContext) {
  const k = kInit({
    canvas,
    width: 160,
    height: 144,
    scale: 1,
    pixelDensity: 1,
    maxFPS: 60,
    global: false,
    crisp: true,
    background: [220, 233, 177],
    touchToMouse: false,
    debug: false,
    loadingScreen: false,
  });

  const SHADE_LIGHT = [170, 194, 130] as const;
  const SHADE_DARK = [100, 132, 104] as const;
  const SHADE_INK = [40, 72, 62] as const;

  // Ground platform
  k.add([k.rect(160, 12), k.pos(0, 132), k.color(SHADE_DARK[0], SHADE_DARK[1], SHADE_DARK[2])]);

  // Player sprite (10x10 square)
  const player = k.add([k.rect(10, 10), k.pos(24, 122), k.color(SHADE_INK[0], SHADE_INK[1], SHADE_INK[2])]);

  // Collectable gem
  const gem = k.add([k.rect(6, 6), k.pos(80, 70), k.color(SHADE_LIGHT[0], SHADE_LIGHT[1], SHADE_LIGHT[2])]);

  let heldKeys = new Set<string>();
  let prevKeys = new Set<string>();
  let score = 0;
  let highScore = 0;
  let combo = 0;

  // Restore saved high score
  if (host?.storage) {
    const saved = host.storage.load();
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (typeof parsed.highScore === 'number') {
          highScore = parsed.highScore;
        }
      } catch {
        // Fall back to 0
      }
    }
  }

  const clamp = (val: number, min: number, max: number) => Math.max(min, Math.min(max, val));
  const justPressed = (key: string) => heldKeys.has(key) && !prevKeys.has(key);

  k.onUpdate(() => {
    const dt = Math.min(k.dt(), 0.05);
    const speed = heldKeys.has('A') ? 110 : 70;

    if (justPressed('A')) {
      host?.audio?.playSfx('dash', { gain: 0.22 });
    }

    const dx = (Number(heldKeys.has('RIGHT')) - Number(heldKeys.has('LEFT'))) * speed * dt;
    const dy = (Number(heldKeys.has('DOWN')) - Number(heldKeys.has('UP'))) * speed * dt;

    player.pos.x = clamp(player.pos.x + dx, 2, 148);
    player.pos.y = clamp(player.pos.y + dy, 8, 122);

    // Collision check
    const dist = Math.hypot(player.pos.x - gem.pos.x, player.pos.y - gem.pos.y);
    if (dist < 8) {
      score += 10;
      combo = Math.min(combo + 1, 8);
      host?.audio?.playSfx('coin', { pitch: 0.95 + combo * 0.08 });
      gem.pos.x = 16 + Math.random() * 128;
      gem.pos.y = 16 + Math.random() * 96;

      if (score > highScore && host?.storage) {
        highScore = score;
        host.storage.save(JSON.stringify({ highScore }));
      }
    }

    prevKeys = new Set(heldKeys);
  });

  return {
    setInput(keys: readonly string[]) {
      heldKeys = new Set(keys);
    },
    destroy() {
      // Clean up game session
    },
  };
}
`;

export const PIXEL_V1_STARTER_SOURCE = `import type { GameModule } from '@slopboy/sdk';

/**
 * Slopboy Pixel V1 Starter (Compatibility Runtime)
 *
 * Hardware Display: 160x144 logical resolution, 4 indexed colors (0: light to 3: dark).
 *
 * Controls:
 *   ctx.input.down('LEFT' | 'RIGHT' | 'UP' | 'DOWN' | 'A' | 'B' | 'START' | 'SELECT')
 *   ctx.input.pressed(...)
 *
 * Persistence:
 *   ctx.storage?.load(), ctx.storage?.save(string)
 */
let playerX = 76;
let playerY = 120;
let score = 0;
let highScore = 0;
let coinX = 80;
let coinY = 60;

const game: GameModule = {
  init(ctx) {
    playerX = 76;
    playerY = 120;
    score = 0;
    coinX = 80;
    coinY = 60;

    if (ctx.storage) {
      const saved = ctx.storage.load();
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (typeof parsed.highScore === 'number') {
            highScore = parsed.highScore;
          }
        } catch {
          // ignore
        }
      }
    }
  },

  update(ctx, dt) {
    const speed = 60 * Math.min(Math.max(dt, 0), 0.05);
    if (ctx.input.down('LEFT')) playerX = Math.max(0, playerX - speed);
    if (ctx.input.down('RIGHT')) playerX = Math.min(152, playerX + speed);
    if (ctx.input.down('UP')) playerY = Math.max(0, playerY - speed);
    if (ctx.input.down('DOWN')) playerY = Math.min(136, playerY + speed);

    const dist = Math.hypot(playerX - coinX, playerY - coinY);
    if (dist < 8) {
      score += 10;
      coinX = 10 + Math.floor(Math.random() * 140);
      coinY = 10 + Math.floor(Math.random() * 110);

      if (score > highScore && ctx.storage) {
        highScore = score;
        ctx.storage.save(JSON.stringify({ highScore }));
      }
    }
  },

  draw(ctx) {
    // Clear background to color 0
    ctx.screen.clear(0);

    // Ground platform in color 1
    ctx.screen.rect(0, 138, 160, 6, 1);

    // Player in color 3 (darkest)
    ctx.screen.rect(Math.round(playerX), Math.round(playerY), 8, 8, 3);

    // Collectable coin in color 2
    ctx.screen.rect(Math.round(coinX), Math.round(coinY), 6, 6, 2);
  },
};

export default game;
`;

export const PHASER_STARTER_SOURCE = `import Phaser from 'phaser';

/**
 * Slopboy Phaser 4 Starter (Planned P1 Adapter)
 *
 * Hardware Display: 160x144 logical resolution, 4 indexed colors.
 */
export default class StarterScene extends Phaser.Scene {
  private player!: Phaser.GameObjects.Rectangle;
  private cursors: Record<string, boolean> = {};

  constructor() {
    super({ key: 'StarterScene' });
  }

  create() {
    this.cameras.main.setBackgroundColor('#dce9b1');
    this.player = this.add.rectangle(80, 72, 10, 10, 0x28483e);
  }

  update() {
    const speed = 2;
    if (this.cursors['LEFT']) this.player.x -= speed;
    if (this.cursors['RIGHT']) this.player.x += speed;
    if (this.cursors['UP']) this.player.y -= speed;
    if (this.cursors['DOWN']) this.player.y += speed;
  }

  setInput(keys: readonly string[]) {
    this.cursors = {};
    for (const k of keys) this.cursors[k] = true;
  }
}
`;

export const PIXI_STARTER_SOURCE = `import { Application, Graphics } from 'pixi.js';

/**
 * Slopboy PixiJS 8 Starter (Planned P2 Feasibility Adapter)
 *
 * Hardware Display: 160x144 logical resolution, 4 indexed colors.
 */
export default async function createPixiGame(canvas: HTMLCanvasElement) {
  const app = new Application();
  await app.init({
    canvas,
    width: 160,
    height: 144,
    backgroundColor: 0xdce9b1,
    resolution: 1,
    autoDensity: true,
  });

  const player = new Graphics();
  player.rect(0, 0, 10, 10);
  player.fill(0x28483e);
  player.x = 75;
  player.y = 67;
  app.stage.addChild(player);

  return {
    app,
    destroy() {
      app.destroy(true, { children: true });
    },
  };
}
`;

/**
 * Returns engine recommendations based on the user's game concept or genre.
 * Engine selection is recommendation-based, never hard-bound.
 */
export function recommendEngine(promptOrGenre: string): EngineRecommendation {
  const text = (promptOrGenre || '').toLowerCase();
  const futureEngineNote = 'Phaser 4 is registered for this kind of game but remains planned; it is not an executable cartridge target yet.';

  if (text.includes('3d') || text.includes('three.js') || text.includes('threejs') || text.includes('3-d')) {
    return {
      recommendedEngine: 'kaplay',
      engineName: 'KAPLAY',
      rationale: 'Slopboy has no registered 3D engine adapter yet. KAPLAY is only a 2D fallback; adapt the concept into a 2D game or wait for a separately reviewed 3D renderer such as a future Three.js adapter.',
      alternatives: [],
    };
  }

  if (text.includes('physics') || text.includes('tilemap') || text.includes('rpg') || text.includes('scene')) {
    return {
      recommendedEngine: 'kaplay',
      engineName: 'KAPLAY',
      rationale: `KAPLAY is the only current game-framework starter. Keep the first playable scope focused; ${futureEngineNote}`,
      alternatives: [
        {engineId: 'phaser', engineName: 'Phaser 4', rationale: futureEngineNote},
      ],
    };
  }

  if (text.includes('shader') || text.includes('render') || text.includes('custom visual')) {
    return {
      recommendedEngine: 'kaplay',
      engineName: 'KAPLAY',
      rationale: 'No graphics-only renderer adapter is ready yet. Use KAPLAY for a focused 2D visual prototype; PixiJS remains planned and needs a Slopboy gameplay kit.',
      alternatives: [
        {engineId: 'pixi', engineName: 'PixiJS 8', rationale: 'Planned renderer only; not available for cartridge authoring or preview.'},
      ],
    };
  }

  if (text.includes('minimal') || text.includes('retro direct') || text.includes('procedural pixel')) {
    return {
      recommendedEngine: 'kaplay',
      engineName: 'KAPLAY',
      rationale: 'KAPLAY is the current authoring candidate. Pixel V1 is a legacy compatibility runtime, not the default for new games.',
      alternatives: [
        {engineId: 'pixel-v1', engineName: 'Pixel V1', rationale: 'Legacy compatibility only; use for existing curated projects.'},
      ],
    };
  }

  return {
    recommendedEngine: 'kaplay',
    engineName: 'KAPLAY',
    rationale: 'KAPLAY is the current version-pinned authoring template for compact 2D games. Owner preview remains blocked until its module-linking and runtime acceptance gates pass.',
    alternatives: [
      {engineId: 'phaser', engineName: 'Phaser 4', rationale: futureEngineNote},
      {engineId: 'pixel-v1', engineName: 'Pixel V1', rationale: 'Legacy compatibility only; not a new-project default.'},
    ],
  };
}

/**
 * MCP Tool: list_supported_engines
 *
 * Discovers approved engine descriptors, versions, status, and device constraints.
 * Does NOT label experimental engines as production-ready.
 */
export function listSupportedEngines(options?: { deviceProfile?: string }): readonly SupportedEngineInfo[] {
  const profile = resolveDeviceProfile(options?.deviceProfile);
  const registry = getEngineRegistry();

  const recommendationsMap: Record<EngineId, readonly string[]> = {
    kaplay: ['Arcade', 'Action', 'Puzzle', 'Platformer', 'Fast prototypes'],
    phaser: ['Physics', 'Tilemaps', 'Multiple scenes', 'Particles', 'RPG'],
    pixi: ['Custom rendering', 'WebGL2 shaders', 'Visual experiments'],
    'pixel-v1': ['Minimal retro', 'Direct pixel drawing', 'Original compatibility'],
  };

  return registry.map(desc => ({
    id: desc.id,
    name: desc.name,
    version: desc.version,
    adapterProtocol: desc.adapterProtocol,
    status: desc.status,
    availability: desc.availability,
    runtimeKind: desc.runtimeKind,
    supportedDeviceProfiles: desc.supportedDeviceProfiles,
    templateDeviceProfiles: desc.templateDeviceProfiles,
    isProductionReady: desc.availability.publicPublish === 'ready',
    description: desc.description,
    allowedImports: desc.allowedImports,
    entrypointExtensions: desc.entrypointExtensions,
    capabilities: desc.capabilities,
    recommendedFor: recommendationsMap[desc.id] || [],
    deviceOutput: describeDeviceOutput(profile),
  }));
}

/**
 * MCP Tool: get_engine_capabilities
 *
 * Detailed API recommendations, limitations, allowed imports, and guidelines for an engine.
 */
export function getEngineCapabilities(options: { engineId: string; deviceProfile?: string }): EngineCapabilitiesInfo {
  const desc = getEngineDescriptor(options.engineId);
  if (!desc) {
    throw new Error(`Unknown engineId "${options.engineId}". Supported engines: ${Object.keys(ENGINE_REGISTRY).join(', ')}`);
  }
  const profile = resolveDeviceProfile(options.deviceProfile);
  const output = describeDeviceOutput(profile);
  const audioGuideline = desc.id === 'kaplay'
    ? 'KAPLAY may use the documented host?.audio bridge for SFX and procedural tones.'
    : 'Audio is adapter-specific; do not assume the KAPLAY host audio bridge exists for this engine.';
  const guidelines = [
    `Target: ${desc.name} (${desc.version}) on ${profile.id} (${output.width}x${output.height}, ${output.colors} indexed colors).`,
    `Readiness: template=${desc.availability.template}, privateBuild=${desc.availability.privateBuild}, ownerPreview=${desc.availability.ownerPreview}, publicPublish=${desc.availability.publicPublish}.`,
    `Runtime-supported device profiles: ${desc.supportedDeviceProfiles.join(', ') || 'none'}.`,
    `Template-supported device profiles: ${desc.templateDeviceProfiles.join(', ') || 'none'}.`,
    `Entrypoint must be in src/ with extension ${desc.entrypointExtensions.join(' or ')}.`,
    `Allowed imports: ${desc.allowedImports.join(', ')}. Remote CDN scripts and unapproved packages are strictly rejected.`,
    'No DOM access (window, document) and no network calls (fetch, WebSocket).',
    audioGuideline,
    'Persistence must use the Host Storage API envelope only where the selected adapter supports it.',
    ...SAVE_AUTHORING_GUIDELINES,
  ].join('\n');

  return {
    engine: desc,
    hardwareConstraints: {
      ...output,
      buttons: [...profile.inputs],
    },
    allowedImports: [...desc.allowedImports],
    forbiddenApis: Object.keys(FORBIDDEN_IDENTIFIERS_INFO),
    entrypointRequirement: `Single module in src/ exporting lifecycle handlers or default setup function.`,
    saveProtocol: 'envelope-v2',
    bestFor: recommendEngine(desc.id).alternatives.map(a => a.rationale),
    guidelines,
  };
}

/**
 * MCP Tool: get_game_template
 *
 * Returns a fully typed, validated starter cartridge project for an engine.
 */
function createKaplayStarterSource(profile: Readonly<V2HardwareProfile>): string {
  const showcase = V2_DEVICE_SHOWCASE.find(item => item.id === profile.id);
  const palette = showcase?.palettes.find(item => item.id === showcase.defaultPaletteId);
  if (!palette || palette.colors.length !== profile.display.indexedColors) {
    throw new Error(`No complete default indexed palette for ${profile.id}`);
  }
  const rgb = (hex: string): readonly [number, number, number] => {
    const value = hex.replace(/^#/, '');
    if (!/^[0-9a-f]{6}$/i.test(value)) throw new Error(`Invalid palette color for ${profile.id}`);
    return [Number.parseInt(value.slice(0, 2), 16), Number.parseInt(value.slice(2, 4), 16), Number.parseInt(value.slice(4, 6), 16)];
  };
  const colors = palette.colors.map(rgb);
  const pick = (index: number) => colors[Math.min(colors.length - 1, Math.round(index * (colors.length - 1) / 3))];
  const [background, light, dark, ink] = [pick(0), pick(1), pick(2), pick(3)];
  const {width, height, indexedColors} = profile.display;
  const replace = (source: string, before: string, after: string) => {
    if (!source.includes(before)) throw new Error(`KAPLAY starter template drift: missing ${before}`);
    return source.replace(before, after);
  };
  let source = KAPLAY_STARTER_SOURCE;
  source = replace(source, 'Logical Display: 160x144 pixels.', `Logical Display: ${width}x${height} pixels.`);
  source = replace(source,
    'Indexed Colors: 4 shades [Shade 0 BG: (220, 233, 177), Shade 1 Light: (170, 194, 130), Shade 2 Dark: (100, 132, 104), Shade 3 Ink: (40, 72, 62)].',
    `Indexed Colors: ${indexedColors} colors from the ${showcase?.name ?? profile.id} default palette (${palette.name}).`);
  source = replace(source, 'width: 160,', `width: ${width},`);
  source = replace(source, 'height: 144,', `height: ${height},`);
  source = replace(source, 'background: [220, 233, 177],', `background: [${background.join(', ')}],`);
  source = replace(source, 'const SHADE_LIGHT = [170, 194, 130] as const;', `const SHADE_LIGHT = [${light.join(', ')}] as const;`);
  source = replace(source, 'const SHADE_DARK = [100, 132, 104] as const;', `const SHADE_DARK = [${dark.join(', ')}] as const;`);
  source = replace(source, 'const SHADE_INK = [40, 72, 62] as const;', `const SHADE_INK = [${ink.join(', ')}] as const;`);
  source = replace(source, 'const SHADE_INK = [40, 72, 62] as const;',
    `const SHADE_INK = [${ink.join(', ')}] as const;\n  const INDEXED_PALETTE = [${colors.map(color => `[${color.join(', ')}]`).join(', ')}] as const;`);
  source = replace(source, 'k.rect(160, 12)', `k.rect(${width}, 12)`);
  source = replace(source, 'k.pos(0, 132)', `k.pos(0, ${height - 12})`);
  source = replace(source, 'k.pos(24, 122)', `k.pos(24, ${height - 22})`);
  source = replace(source, 'k.pos(80, 70)', `k.pos(${Math.floor(width / 2)}, ${Math.floor(height / 2)})`);
  source = replace(source, 'clamp(player.pos.x + dx, 2, 148)', `clamp(player.pos.x + dx, 2, ${width - 12})`);
  source = replace(source, 'clamp(player.pos.y + dy, 8, 122)', `clamp(player.pos.y + dy, 8, ${height - 22})`);
  source = replace(source, 'gem.pos.x = 16 + Math.random() * 128;', `gem.pos.x = 16 + Math.random() * ${width - 32};`);
  source = replace(source, 'gem.pos.y = 16 + Math.random() * 96;', `gem.pos.y = 16 + Math.random() * ${height - 32};`);
  return source;
}

export function getGameTemplate(options: {
  engineId: string;
  deviceProfile?: string;
  title?: string;
  gameId?: string;
  revisionId?: string;
}): GameTemplateResult {
  const desc = getEngineDescriptor(options.engineId);
  if (!desc) {
    throw new Error(`Unknown engineId "${options.engineId}". Supported engines: ${Object.keys(ENGINE_REGISTRY).join(', ')}`);
  }

  if (desc.availability.template === 'planned' || desc.availability.template === 'blocked') {
    throw new Error(`ENGINE_NOT_READY: ${desc.name} does not have a maintained authoring template yet`);
  }

  const profile = resolveDeviceProfile(options.deviceProfile);
  const deviceProfile = profile.id;
  // Device compatibility is declared beside the engine template, not inferred from engine family.
  // Fail closed rather than hand an agent an incompatible starter for a profile without a runtime path.
  if (!desc.templateDeviceProfiles.includes(profile.id)) {
    throw new Error(`No maintained ${desc.name} starter template for device profile "${profile.id}"`);
  }
  const output = describeDeviceOutput(profile);
  const gameId = options.gameId || '00000000-0000-4000-8000-000000000001';
  const revisionId = options.revisionId || '00000000-0000-4000-8000-000000000002';
  const title = options.title || `Starter ${desc.name} Game`;

  let entrypoint = 'src/game.ts';
  let sourceCode = desc.id === 'kaplay' ? createKaplayStarterSource(profile) : KAPLAY_STARTER_SOURCE;
  let licenseNotice = KAPLAY_LICENSE_NOTICE;

  if (desc.id === 'pixel-v1') {
    sourceCode = PIXEL_V1_STARTER_SOURCE;
    licenseNotice = '/* MIT License - Slopboy Curated Runtime */';
  } else if (desc.id === 'phaser') {
    sourceCode = PHASER_STARTER_SOURCE;
    licenseNotice = '/* MIT License - Phaser */';
  } else if (desc.id === 'pixi') {
    sourceCode = PIXI_STARTER_SOURCE;
    licenseNotice = '/* MIT License - PixiJS */';
  }

  const manifest: CartridgeManifestV2 = {
    schemaVersion: 1,
    gameId,
    revisionId,
    title,
    deviceProfile,
    engine: {
      id: desc.id,
      version: desc.version,
      adapterProtocol: desc.adapterProtocol,
    },
    entrypoint,
    assets: [],
    controls: ['UP', 'DOWN', 'LEFT', 'RIGHT', 'A', 'B'],
  };

  const files: Record<string, string> = {
    'manifest.json': JSON.stringify(manifest, null, 2) + '\n',
    [entrypoint]: sourceCode,
    'README.md': [
      `# ${title}`,
      '',
      `Engine: ${desc.name} (${desc.version})`,
      `Device Profile: ${deviceProfile} (${output.width}x${output.height}, ${output.colors}-color indexed palette)`,
      '',
      '## Controls',
      '- D-Pad: UP, DOWN, LEFT, RIGHT',
      '- Buttons: A (Action), B (Secondary), START, SELECT',
      '',
      '## Notes for AI Coding Agents',
      '- Do not add remote CDN imports or unapproved npm packages.',
      '- Do not access window, document, fetch, or localStorage.',
      '- Generate visuals, music and sound effects procedurally from source (or use host?.audio?.playSfx / playTone). Keep assets empty.',
      `- Render all visuals inside the ${output.width}x${output.height} coordinate space.`,
      ...SAVE_AUTHORING_GUIDELINES.map(line=>'- '+line),
    ].join('\n') + '\n',
  };

  return {
    engineId: desc.id,
    engineVersion: desc.version,
    deviceProfile,
    manifest,
    files,
    licenseNotice,
    instructions: getAgentCodingInstructions(desc.id, profile.id),
  };
}

/**
 * Concise coding instructions for AI Coding Agents (ChatGPT, Claude, etc.).
 */
export function getAgentCodingInstructions(engineId?: EngineId, deviceProfile?: string): string {
  const profile = resolveDeviceProfile(deviceProfile);
  const output = describeDeviceOutput(profile);
  const selectedEngine = ENGINE_REGISTRY[engineId || 'kaplay'];
  const engineText = `Target Engine: ${selectedEngine.name} (${selectedEngine.version}); runtime kind: ${selectedEngine.runtimeKind}; status: ${selectedEngine.status}.`;
  const allowedImports = selectedEngine.allowedImports.map(name => `'${name}'`).join(', ');
  const templateAvailableForProfile = selectedEngine.templateDeviceProfiles.includes(profile.id);
  const engineReadiness = [
    `Template: ${selectedEngine.availability.template}`,
    `Private build: ${selectedEngine.availability.privateBuild}`,
    `Owner preview: ${selectedEngine.availability.ownerPreview}`,
    `Public publish: ${selectedEngine.availability.publicPublish}`,
    `Runtime-supported device profiles: ${selectedEngine.supportedDeviceProfiles.join(', ') || 'none'}`,
    `Template-supported device profiles: ${selectedEngine.templateDeviceProfiles.join(', ') || 'none'}`,
    `Template for selected profile ${profile.id}: ${templateAvailableForProfile ? 'available' : 'not available'}`,
  ].join('; ');
  const audioGuidance = selectedEngine.id === 'kaplay'
    ? `## Built-In Hybrid Sound Bank & Procedural Audio

For KAPLAY cartridges, the host may provide \`host?.audio\` inside the sandbox:
- \`host?.audio?.playSfx(id, { gain?, pitch? })\`: plays one of the named effects. Bounds: \`gain\` in \`(0, 0.5]\`, \`pitch\` in \`[0.5, 2.0]\`.
- \`host?.audio?.playTone({ freq, durationMs, wave?, gain? })\`: plays a procedural note using \`square\`, \`triangle\`, \`sine\`, or \`sawtooth\`.

Available Sound Bank IDs (28):
${describeSoundBankForGuide()}`
    : '## Audio\n\nAudio is adapter-specific. Do not assume the KAPLAY host audio bridge exists for this engine; use only audio APIs documented by its maintained adapter.';
  const creativeGuidance = selectedEngine.id === 'kaplay'
    ? `- **Game feel:** Use documented KAPLAY APIs for a clear title → play → pause → win/loss flow, clamped delta time, edge-triggered input, readable feedback and restart.`
    : '- **Game feel:** Follow the selected adapter documentation for scene flow, timing, input edges, effects and cleanup. Do not copy KAPLAY APIs into another engine.';
  const paletteGuidance = output.colors === 4
    ? 'Use the four indexed shades to establish a clear hierarchy; palette cosmetics do not increase the number of available colors.'
    : `Use the device's ${output.colors} indexed colors deliberately; palette cosmetics do not increase the number of available colors.`;

  return `
# Slopboy Game Creation Instructions for AI Coding Agents

${engineText}
Readiness: ${engineReadiness}
Do not author with this engine/profile unless the template is ready AND the selected profile is in its template-supported profile list (or the user explicitly requests a legacy compatibility lane).

## Virtual Console Hardware Specification (Hard Boundaries)
1. Logical Display: ${output.width} x ${output.height} pixels. Aspect ratio ${output.aspectRatio}.
2. Palette: ${output.colors} indexed colors. ${paletteGuidance}
3. Physical Controls: ${profile.inputs.join(', ')}.

## Strict Security & Sandbox Rules (Non-Negotiable)
- NO DOM access: 'window', 'document', and DOM element creation are forbidden.
- NO Network access: 'fetch', 'XMLHttpRequest', 'WebSocket' are forbidden. Games are offline-first.
- NO Remote imports: no URL imports or external CDNs.
- NO Arbitrary packages: only the selected engine's exact imports are allowed: ${allowedImports}.
- NO Dynamic code evaluation: 'eval', 'Function' constructors and dynamic imports are forbidden.
- Persistence: use only the documented host storage contract supported by this adapter. Never use browser storage directly.

${audioGuidance}

## Creative Freedom & Craft Suggestions
Slopboy is an imaginary handheld. Treat the ${output.width}x${output.height} screen and ${output.colors}-color indexed output as the creative canvas, while respecting the exact profile and controls.
- Invent original mechanics and clear game loops; genre is optional.
- Keep important objects and text readable at the target logical resolution.
${creativeGuidance}

## Save capabilities and persistence
${SAVE_AUTHORING_GUIDELINES.map(line=>'- '+line).join('\n')}

## Development Guidelines
- Use the maintained starter and documented lifecycle for the selected engine.
- Keep game logic responsive to host lifecycle and dispose all engine resources on shutdown.
- Generate visuals and audio procedurally unless the selected adapter explicitly supports approved local assets.
- All visuals must fit within the ${output.width}x${output.height} logical viewport.
`.trim();
}

/**
 * Scans source code and produces structured, actionable diagnostics for AI agents.
 */
export function scanSourceDiagnostics(
  source: string,
  engine: EngineDescriptor,
  fileName = 'src/game.ts'
): AgentDiagnostic[] {
  const diagnostics: AgentDiagnostic[] = [];

  if (!source || source.trim().length === 0) {
    diagnostics.push({
      severity: 'error',
      code: 'EMPTY_SOURCE',
      message: 'Source code cannot be empty.',
      file: fileName,
      suggestedFix: 'Provide a valid cartridge source module exporting a game setup function.',
    });
    return diagnostics;
  }

  const sourceFile = ts.createSourceFile(fileName, source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);

  // Parse diagnostics
  const parseErrors = (sourceFile as ts.SourceFile & { parseDiagnostics?: readonly ts.Diagnostic[] }).parseDiagnostics || [];
  for (const err of parseErrors) {
    const loc = err.start !== undefined ? sourceFile.getLineAndCharacterOfPosition(err.start) : null;
    diagnostics.push({
      severity: 'error',
      code: 'SYNTAX_ERROR',
      message: ts.flattenDiagnosticMessageText(err.messageText, ' '),
      line: loc ? loc.line + 1 : undefined,
      column: loc ? loc.character + 1 : undefined,
      file: fileName,
      suggestedFix: 'Fix the syntax error at the indicated position.',
    });
  }

  const allowedImportsSet = new Set<string>(engine.allowedImports);
  let hasExport = false;

  function walk(node: ts.Node): void {
    // Import checks
    if (ts.isImportDeclaration(node)) {
      const moduleSpecifier = node.moduleSpecifier;
      if (ts.isStringLiteral(moduleSpecifier)) {
        const importPath = moduleSpecifier.text;
        const loc = sourceFile.getLineAndCharacterOfPosition(node.getStart());

        // Remote imports
        if (importPath.includes(':') || importPath.startsWith('//')) {
          diagnostics.push({
            severity: 'error',
            code: 'REMOTE_IMPORT_FORBIDDEN',
            message: `Remote import "${importPath}" is forbidden. Games cannot load external scripts.`,
            line: loc.line + 1,
            column: loc.character + 1,
            file: fileName,
            suggestedFix: `Remove remote import. Use approved engine import "${engine.allowedImports[0]}".`,
          });
        } else {
          const isRelative = importPath.startsWith('./') || importPath.startsWith('../');
          if (!isRelative && !allowedImportsSet.has(importPath)) {
            diagnostics.push({
              severity: 'error',
              code: 'UNAPPROVED_MODULE',
              message: `Module "${importPath}" is not approved for engine "${engine.id}". Allowed: ${engine.allowedImports.join(', ')}`,
              line: loc.line + 1,
              column: loc.character + 1,
              file: fileName,
              suggestedFix: `Remove "${importPath}". Slopboy cartridges cannot use unapproved npm packages.`,
            });
          }
        }
      }
    }

    // CommonJS import = require
    if (ts.isImportEqualsDeclaration(node)) {
      const loc = sourceFile.getLineAndCharacterOfPosition(node.getStart());
      diagnostics.push({
        severity: 'error',
        code: 'COMMONJS_IMPORT_FORBIDDEN',
        message: "CommonJS 'import = require(...)' syntax is forbidden.",
        line: loc.line + 1,
        column: loc.character + 1,
        file: fileName,
        suggestedFix: "Use standard ES Module import syntax: import ... from '...';",
      });
    }

    // Dynamic import()
    if (node.kind === ts.SyntaxKind.ImportKeyword && node.parent && ts.isCallExpression(node.parent)) {
      const loc = sourceFile.getLineAndCharacterOfPosition(node.getStart());
      diagnostics.push({
        severity: 'error',
        code: 'DYNAMIC_IMPORT_FORBIDDEN',
        message: "Dynamic 'import(...)' calls are forbidden in cartridges.",
        line: loc.line + 1,
        column: loc.character + 1,
        file: fileName,
        suggestedFix: 'Declare all imports statically at the top of the file.',
      });
    }

    // Forbidden identifiers (window, document, fetch, etc.)
    if (ts.isIdentifier(node)) {
      const name = node.text;
      const forbidden = FORBIDDEN_IDENTIFIERS_INFO[name];
      if (forbidden) {
        // Exclude property access like obj.window
        const isPropAccess = ts.isPropertyAccessExpression(node.parent) && node.parent.name === node;
        if (!isPropAccess) {
          const loc = sourceFile.getLineAndCharacterOfPosition(node.getStart());
          diagnostics.push({
            severity: 'error',
            code: forbidden.code,
            message: forbidden.desc,
            line: loc.line + 1,
            column: loc.character + 1,
            file: fileName,
            suggestedFix: forbidden.fix,
          });
        }
      }
    }

    // Export check
    if (ts.isExportAssignment(node) || ts.isExportDeclaration(node)) {
      hasExport = true;
    }
    if (ts.canHaveModifiers(node)) {
      const modifiers = ts.getModifiers(node);
      if (modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)) {
        hasExport = true;
      }
    }

    ts.forEachChild(node, walk);
  }

  walk(sourceFile);

  if (!hasExport) {
    diagnostics.push({
      severity: 'error',
      code: 'MISSING_EXPORT',
      message: 'Cartridge source must export at least one lifecycle function or default export.',
      file: fileName,
      suggestedFix: "Add 'export default createGame;' or 'export default game;' at the end of the file.",
    });
  }

  return diagnostics;
}

/**
 * Validates cartridge source and manifest, producing an actionable report for AI agents.
 */
export function validateGameSource(options: {
  engineId: string;
  sourceCode: string;
  manifest?: Partial<CartridgeManifestV2>;
}): ValidationReport {
  const desc = getEngineDescriptor(options.engineId);
  const diagnostics: AgentDiagnostic[] = [];

  if (!desc) {
    diagnostics.push({
      severity: 'error',
      code: 'UNKNOWN_ENGINE',
      message: `Unknown engine "${options.engineId}". Allowed engines: ${Object.keys(ENGINE_REGISTRY).join(', ')}`,
      suggestedFix: `Choose an approved engine: ${Object.keys(ENGINE_REGISTRY).join(', ')}.`,
    });
    return {
      valid: false,
      engineId: options.engineId,
      diagnostics,
      errorCount: 1,
      warningCount: 0,
      summary: `Validation failed: unknown engine "${options.engineId}".`,
    };
  }

  // Validate manifest if provided
  if (options.manifest) {
    try {
      validateManifestV2(options.manifest);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const code = err instanceof ManifestError ? err.code : 'MANIFEST_INVALID';
      diagnostics.push({
        severity: 'error',
        code: `MANIFEST_${code}`,
        message: msg,
        file: 'manifest.json',
        suggestedFix: 'Ensure manifest satisfies CartridgeManifestV2 schema with immutable UUIDs and relative paths.',
      });
    }
  }

  // Validate source code
  const sourceDiagnostics = scanSourceDiagnostics(options.sourceCode, desc);
  diagnostics.push(...sourceDiagnostics);

  const errors = diagnostics.filter(d => d.severity === 'error');
  const warnings = diagnostics.filter(d => d.severity === 'warning');

  const summary = errors.length === 0
    ? `Cartridge validation succeeded for engine "${desc.name}" (${desc.version}).`
    : `Cartridge validation failed with ${errors.length} error(s) and ${warnings.length} warning(s).`;

  return {
    valid: errors.length === 0,
    engineId: desc.id,
    diagnostics,
    errorCount: errors.length,
    warningCount: warnings.length,
    summary,
  };
}
