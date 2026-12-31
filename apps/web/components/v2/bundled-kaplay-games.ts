import { getSupportedDevices, type DeviceId, type EngineId } from './library-devices';

export interface BundledKaplayGame {
  readonly kind: 'bundled';
  readonly id: string;
  readonly gameId: string;
  readonly revisionId: string;
  readonly title: string;
  readonly genre: string;
  readonly description: string;
  readonly engineId: EngineId;
  readonly primaryDevice: DeviceId;
  readonly supportedDevices: readonly DeviceId[];
  readonly releaseOrder: number;
  readonly sandboxUrl: string;
  readonly serial: string;
  readonly playHref: `/play/${string}`;
}

// Exact immutable identifiers from the checked-in vetted KAPLAY example manifests.
export const BUNDLED_KAPLAY_GAMES: readonly BundledKaplayGame[] = [
  {
    kind: 'bundled',
    id: 'prism-realm',
    gameId: 'e6f9b3c4-7a28-4d51-b936-8d4c2a70e507',
    revisionId: 'b9d4e7a1-5f82-4c63-8a19-7e3b9c24f808',
    title: 'Prism Realm',
    genre: 'Adventure',
    description:
      'Lush 256×192 32-color crystal-kingdom action-adventure on Slopboy Fold SP spanning 3 vibrant zones, directional crystal slashes, and the Sanctum Guardian.',
    engineId: 'kaplay',
    primaryDevice: 'slopboy-fold',
    supportedDevices: getSupportedDevices('slopboy-fold'),
    releaseOrder: 6,
    sandboxUrl: '/v2/kaplay-prism-realm.html',
    serial: 'SB-004FSP',
    playHref: '/play/prism-realm',
  },
  {
    kind: 'bundled',
    id: 'neon-drift',
    gameId: 'd5e2a4b8-9c13-4f76-a208-7b3e6d91c405',
    revisionId: 'a8c1f6e2-4d95-4b30-9e74-6c2a8f15d906',
    title: 'Neon Drift',
    genre: 'Shooter',
    description:
      'High-speed 240×160 widescreen starfighter shooter on Slopboy 2000 Wide with spread plasma, phase dash, boss dreadnoughts, and live 16-color palettes.',
    engineId: 'kaplay',
    primaryDevice: 'slopboy-wide',
    supportedDevices: getSupportedDevices('slopboy-wide'),
    releaseOrder: 5,
    sandboxUrl: '/v2/kaplay-neon-drift.html',
    serial: 'SB-003WDE',
    playHref: '/play/neon-drift',
  },
  {
    kind: 'bundled',
    id: 'pocket-pulse',
    gameId: 'f8a1c3d5-4e62-4b97-8c14-9e2a5f38b712',
    revisionId: 'c1e4a8b2-7d39-4f56-9a21-8b4c6e30d914',
    title: 'Pocket Pulse',
    genre: 'Arcade',
    description:
      'Fast 128×128 16-color square-arena arcade action on Slopboy Pocket with Nova shockwaves, phase blink dashes, sweeping lasers, and combo orbs.',
    engineId: 'kaplay',
    primaryDevice: 'slopboy-pocket',
    supportedDevices: getSupportedDevices('slopboy-pocket'),
    releaseOrder: 7,
    sandboxUrl: '/v2/kaplay-pocket-pulse.html',
    serial: 'SB-002PKT',
    playHref: '/play/pocket-pulse',
  },
  {
    kind: 'bundled',
    id: 'crypt-blade',
    gameId: 'b4c8e1f2-3a7d-4e91-9b52-8f60a1c3d401',
    revisionId: 'e9a2d5c8-6b14-4f3a-a87c-2d4e9b10f502',
    title: 'Crypt Blade',
    genre: 'Action Dungeon',
    description:
      '4-room dungeon adventure with directional sword slashes, invulnerable dash, locked Sanctum gate, and Crypt Warden boss battle.',
    engineId: 'kaplay',
    primaryDevice: 'slopboy-1000',
    supportedDevices: getSupportedDevices('slopboy-1000'),
    releaseOrder: 4,
    sandboxUrl: '/v2/kaplay-crypt-blade.html',
    serial: 'SB-001000',
    playHref: '/play/crypt-blade',
  },
  {
    kind: 'bundled',
    id: 'sky-climber',
    gameId: 'c7f3a9d1-8e25-4b6c-8a41-5e9d2c70b603',
    revisionId: 'f2b6d8e4-1c93-4a75-b619-3a8f4e21c704',
    title: 'Sky Climber',
    genre: 'Platformer',
    description:
      '3-stage scrolling platformer with double jump, air dash, moving platforms, spring pads, checkpoints, and combo coins.',
    engineId: 'kaplay',
    primaryDevice: 'slopboy-1000',
    supportedDevices: getSupportedDevices('slopboy-1000'),
    releaseOrder: 3,
    sandboxUrl: '/v2/kaplay-sky-climber.html',
    serial: 'SB-001000',
    playHref: '/play/sky-climber',
  },
  {
    kind: 'bundled',
    id: 'gem-miner',
    gameId: '39b1f7c2-9a4d-45e8-b8c1-6204d9c3a810',
    revisionId: 'c8d9e0f1-2345-4678-9012-345678abcdef',
    title: 'Gem Miner',
    genre: 'Arcade',
    description:
      'Collect gems across procedurally shifting caverns on Slopboy 1000 with persistent high scores.',
    engineId: 'kaplay',
    primaryDevice: 'slopboy-1000',
    supportedDevices: getSupportedDevices('slopboy-1000'),
    releaseOrder: 1,
    sandboxUrl: '/v2/kaplay-gem-miner.html',
    serial: 'SB-001000',
    playHref: '/play/gem-miner',
  },
  {
    kind: 'bundled',
    id: 'star-hopper',
    gameId: '7a4e2c18-5f3b-4d90-a612-8b3d1e4f9c20',
    revisionId: 'd1e2f3a4-5678-49ab-8cde-0123456789ab',
    title: 'Star Hopper',
    genre: 'Arcade',
    description:
      'Weave through drifting meteors and collect star beacons with boost and vertical hop maneuvers.',
    engineId: 'kaplay',
    primaryDevice: 'slopboy-1000',
    supportedDevices: getSupportedDevices('slopboy-1000'),
    releaseOrder: 2,
    sandboxUrl: '/v2/kaplay-star-hopper.html',
    serial: 'SB-001000',
    playHref: '/play/star-hopper',
  },
] as const;

export function findBundledKaplayGame(idOrSlug: string): BundledKaplayGame | null {
  const normalized = idOrSlug.trim().toLowerCase();
  return (
    BUNDLED_KAPLAY_GAMES.find(
      game => game.id === normalized || game.gameId.toLowerCase() === normalized,
    ) ?? null
  );
}
