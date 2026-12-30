export type DeviceId = 'slopboy-1000' | 'slopboy-pocket' | 'slopboy-wide' | 'slopboy-fold';

export interface DeviceBadgeMeta {
  readonly id: DeviceId;
  readonly name: string;
  readonly shortLabel: string;
  readonly generation: string;
  readonly colors: number;
  readonly resolution: string;
  readonly pixels: number;
}

export const DEVICE_CATALOG: readonly DeviceBadgeMeta[] = [
  {
    id: 'slopboy-1000',
    name: 'Slopboy 1000',
    shortLabel: '1000',
    generation: 'GEN 01',
    colors: 4,
    resolution: '160×144',
    pixels: 160 * 144,
  },
  {
    id: 'slopboy-pocket',
    name: 'Slopboy Pocket',
    shortLabel: 'Pocket',
    generation: 'GEN 02',
    colors: 16,
    resolution: '128×128',
    pixels: 128 * 128,
  },
  {
    id: 'slopboy-wide',
    name: 'Slopboy 2000 Wide',
    shortLabel: '2000 Wide',
    generation: 'GEN 03',
    colors: 16,
    resolution: '240×160',
    pixels: 240 * 160,
  },
  {
    id: 'slopboy-fold',
    name: 'Slopboy Fold SP',
    shortLabel: 'Fold SP',
    generation: 'GEN 04',
    colors: 32,
    resolution: '256×192',
    pixels: 256 * 192,
  },
] as const;

const DEVICE_BY_ID = new Map<DeviceId, DeviceBadgeMeta>(
  DEVICE_CATALOG.map(device => [device.id, device]),
);

export function normalizeDeviceId(deviceProfile?: string | null): DeviceId {
  if (
    deviceProfile === 'slopboy-1000' ||
    deviceProfile === 'slopboy-pocket' ||
    deviceProfile === 'slopboy-wide' ||
    deviceProfile === 'slopboy-fold'
  ) {
    return deviceProfile;
  }
  return 'slopboy-1000';
}

export function getDeviceMeta(deviceProfile?: string | null): DeviceBadgeMeta {
  return DEVICE_BY_ID.get(normalizeDeviceId(deviceProfile)) ?? DEVICE_CATALOG[0];
}

/**
 * Returns all Slopboy handhelds capable of running a cartridge targeting `primaryDeviceProfile`.
 * Higher-generation consoles with larger screens and richer palettes remain backward-compatible
 * with lower-spec cartridges.
 */
export function getSupportedDevices(
  primaryDeviceProfile?: string | null,
  explicit?: readonly DeviceId[],
): readonly DeviceId[] {
  if (explicit && explicit.length > 0) return explicit;
  const primary = normalizeDeviceId(primaryDeviceProfile);
  switch (primary) {
    case 'slopboy-1000':
      return ['slopboy-1000', 'slopboy-wide', 'slopboy-fold'];
    case 'slopboy-pocket':
      return ['slopboy-pocket', 'slopboy-wide', 'slopboy-fold'];
    case 'slopboy-wide':
      return ['slopboy-wide', 'slopboy-fold'];
    case 'slopboy-fold':
      return ['slopboy-fold'];
  }
}

export function getPrimaryDeviceColorCount(primaryDeviceProfile?: string | null): number {
  return getDeviceMeta(primaryDeviceProfile).colors;
}

export function getPrimaryDevicePixels(primaryDeviceProfile?: string | null): number {
  return getDeviceMeta(primaryDeviceProfile).pixels;
}
