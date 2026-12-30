/**
 * High-resolution procedural Canvas decals for all four Slopboy 3D handheld generations:
 * - Slopboy 1000 (classic vertical 4-shade slab)
 * - Slopboy Pocket (compact square 16-color palmtop)
 * - Slopboy 2000 Wide (landscape 3:2 16-color widescreen)
 * - Slopboy Fold SP (hinged 4:3 32-color clamshell)
 * Automatically adapts engraving contrast for light and dark shell finishes.
 */

export type Slopboy3DDeviceProfile =
  | 'slopboy-1000'
  | 'slopboy-pocket'
  | 'slopboy-wide'
  | 'slopboy-fold';

export interface ShellPalette {
  shell: string;
  shadow: string;
  ink: string;
  face: string;
}

export function shellLuminance(hex: string): number {
  const clean = hex.trim().replace('#', '');
  if (clean.length !== 6) return 0.7;
  const n = parseInt(clean, 16);
  if (!Number.isFinite(n)) return 0.7;
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function getToneSet(palette: ShellPalette) {
  const isDark = shellLuminance(palette.shell) < 0.22;
  return {
    isDark,
    grooveDark: isDark ? 'rgba(0,0,0,0.34)' : 'rgba(0,0,0,0.14)',
    grooveLight: isDark ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.28)',
    recessFill: isDark ? 'rgba(0,0,0,0.26)' : 'rgba(0,0,0,0.08)',
    pillFill: isDark ? 'rgba(0,0,0,0.28)' : 'rgba(0,0,0,0.11)',
    recessStroke: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.10)',
    textAlpha: isDark ? 0.84 : 0.64,
    subtleAlpha: isDark ? 0.72 : 0.54,
  };
}

function drawSpeakerDots(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  cols: number,
  rows: number,
  spacing: number,
  radius: number,
  isDark: boolean,
) {
  const startX = cx - ((cols - 1) * spacing) / 2;
  const startY = cy - ((rows - 1) * spacing) / 2;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = startX + c * spacing;
      const y = startY + r * spacing;
      ctx.fillStyle = isDark ? 'rgba(0,0,0,0.72)' : 'rgba(0,0,0,0.52)';
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = isDark ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.24)';
      ctx.beginPath();
      ctx.arc(x + radius * 0.25, y + radius * 0.25, radius * 0.35, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

export function renderFrontDecal(
  palette: ShellPalette,
  gameLabel: string,
  deviceProfile: Slopboy3DDeviceProfile = 'slopboy-1000',
): HTMLCanvasElement {
  if (deviceProfile === 'slopboy-pocket') return renderPocketFrontDecal(palette, gameLabel);
  if (deviceProfile === 'slopboy-wide') return renderWideFrontDecal(palette, gameLabel);
  if (deviceProfile === 'slopboy-fold') return renderFoldBaseDecal(palette);

  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1648;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const t = getToneSet(palette);
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Crisp inner perimeter seam matching the 2D shell lip
  ctx.strokeStyle = t.grooveDark;
  ctx.lineWidth = 3.5;
  roundRectPath(ctx, 22, 22, 980, 1604, 72);
  ctx.stroke();
  ctx.strokeStyle = t.grooveLight;
  ctx.lineWidth = 2;
  roundRectPath(ctx, 26, 26, 972, 1596, 68);
  ctx.stroke();

  // Top cartridge slot recessed bar with left/right detent notches
  ctx.fillStyle = t.pillFill;
  roundRectPath(ctx, 118, 28, 788, 48, 16);
  ctx.fill();
  ctx.strokeStyle = t.recessStroke;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = t.isDark ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.22)';
  roundRectPath(ctx, 154, 48, 62, 8, 4);
  ctx.fill();
  roundRectPath(ctx, 808, 48, 62, 8, 4);
  ctx.fill();

  ctx.fillStyle = palette.ink;
  ctx.globalAlpha = t.textAlpha;
  ctx.font = '800 22px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CART · ' + gameLabel.slice(0, 22).toUpperCase(), 512, 53);
  ctx.globalAlpha = 1;

  // Brand lockup: SLOPBOY [1000] POCKET SYSTEM
  ctx.fillStyle = palette.ink;
  ctx.textAlign = 'left';
  ctx.font = '900 46px system-ui, -apple-system, sans-serif';
  ctx.fillText('SLOPBOY', 78, 144);

  ctx.fillStyle = t.pillFill;
  roundRectPath(ctx, 304, 123, 84, 34, 8);
  ctx.fill();
  if (t.isDark) {
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  ctx.fillStyle = palette.ink;
  ctx.font = '800 22px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('1000', 346, 141);

  ctx.textAlign = 'left';
  ctx.globalAlpha = t.subtleAlpha;
  ctx.font = '700 20px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('POCKET SYSTEM', 406, 142);
  ctx.globalAlpha = 1;

  // Power badge capsule around the 3D LED
  ctx.fillStyle = t.pillFill;
  roundRectPath(ctx, 796, 118, 144, 46, 23);
  ctx.fill();
  ctx.strokeStyle = t.recessStroke;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = palette.ink;
  ctx.globalAlpha = t.textAlpha;
  ctx.font = '800 20px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'left';
  ctx.fillText('PWR', 820, 142);
  ctx.globalAlpha = 1;

  // Subtle recessed circular dish behind D-Pad
  ctx.fillStyle = t.recessFill;
  ctx.beginPath();
  ctx.arc(262, 1126, 158, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = t.recessStroke;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.fillStyle = palette.ink;
  ctx.globalAlpha = t.subtleAlpha;
  ctx.textAlign = 'center';
  ctx.font = '700 19px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('DIRECTIONAL', 262, 1318);

  // Angled pill recess behind A/B buttons
  ctx.save();
  ctx.translate(756, 1114);
  ctx.rotate(-0.34);
  ctx.fillStyle = t.recessFill;
  roundRectPath(ctx, -184, -84, 368, 168, 84);
  ctx.fill();
  ctx.strokeStyle = t.recessStroke;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.restore();

  ctx.globalAlpha = t.textAlpha;
  ctx.font = '800 20px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('B', 680, 1254);
  ctx.fillText('A', 862, 1182);

  ctx.globalAlpha = t.subtleAlpha;
  ctx.font = '800 19px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('SELECT', 368, 1498);
  ctx.fillText('START', 554, 1498);

  // 6 crisp angled speaker grille slots
  ctx.save();
  ctx.translate(824, 1428);
  ctx.rotate(-0.32);
  ctx.globalAlpha = 1;
  for (let i = 0; i < 6; i++) {
    const sx = -92 + i * 32;
    ctx.fillStyle = t.isDark ? 'rgba(0,0,0,0.68)' : 'rgba(0,0,0,0.52)';
    roundRectPath(ctx, sx, -38, 13, 76, 6.5);
    ctx.fill();
    ctx.fillStyle = t.isDark ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.22)';
    roundRectPath(ctx, sx + 11, -34, 3, 68, 1.5);
    ctx.fill();
  }
  ctx.restore();

  ctx.fillStyle = palette.ink;
  ctx.globalAlpha = t.subtleAlpha;
  ctx.font = '700 19px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'left';
  ctx.fillText('GEN 01 · POCKET', 82, 1572);
  ctx.textAlign = 'right';
  ctx.fillText('SERIAL // SB-001000', 942, 1572);
  ctx.globalAlpha = 1;

  return canvas;
}

function renderPocketFrontDecal(palette: ShellPalette, gameLabel: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1408;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const t = getToneSet(palette);
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = t.grooveDark;
  ctx.lineWidth = 3.5;
  roundRectPath(ctx, 22, 22, 980, 1364, 72);
  ctx.stroke();
  ctx.strokeStyle = t.grooveLight;
  ctx.lineWidth = 2;
  roundRectPath(ctx, 26, 26, 972, 1356, 68);
  ctx.stroke();

  // Top cartridge bar
  ctx.fillStyle = t.pillFill;
  roundRectPath(ctx, 136, 28, 752, 44, 14);
  ctx.fill();
  ctx.strokeStyle = t.recessStroke;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = palette.ink;
  ctx.globalAlpha = t.textAlpha;
  ctx.font = '800 20px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CART · ' + gameLabel.slice(0, 20).toUpperCase(), 512, 50);
  ctx.globalAlpha = 1;

  // Brand lockup: SLOPBOY [POCKET]
  ctx.fillStyle = palette.ink;
  ctx.textAlign = 'left';
  ctx.font = '900 42px system-ui, -apple-system, sans-serif';
  ctx.fillText('SLOPBOY', 78, 128);

  ctx.fillStyle = t.pillFill;
  roundRectPath(ctx, 288, 108, 118, 34, 8);
  ctx.fill();
  ctx.fillStyle = palette.ink;
  ctx.font = '800 20px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('POCKET', 347, 126);

  // Power capsule
  ctx.fillStyle = t.pillFill;
  roundRectPath(ctx, 796, 104, 144, 44, 22);
  ctx.fill();
  ctx.strokeStyle = t.recessStroke;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = palette.ink;
  ctx.globalAlpha = t.textAlpha;
  ctx.font = '800 19px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'left';
  ctx.fillText('PWR', 820, 127);
  ctx.globalAlpha = 1;

  // D-Pad dish
  ctx.fillStyle = t.recessFill;
  ctx.beginPath();
  ctx.arc(266, 982, 144, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = t.recessStroke;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Angled A/B pill recess
  ctx.save();
  ctx.translate(744, 976);
  ctx.rotate(-0.34);
  ctx.fillStyle = t.recessFill;
  roundRectPath(ctx, -168, -78, 336, 156, 78);
  ctx.fill();
  ctx.strokeStyle = t.recessStroke;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = palette.ink;
  ctx.globalAlpha = t.textAlpha;
  ctx.textAlign = 'center';
  ctx.font = '800 19px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('B', 670, 1106);
  ctx.fillText('A', 844, 1042);

  ctx.globalAlpha = t.subtleAlpha;
  ctx.font = '800 18px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('SELECT', 376, 1280);
  ctx.fillText('START', 556, 1280);

  drawSpeakerDots(ctx, 832, 1236, 4, 3, 24, 6.5, t.isDark);

  ctx.fillStyle = palette.ink;
  ctx.globalAlpha = t.subtleAlpha;
  ctx.font = '700 18px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'left';
  ctx.fillText('SQUARE 1:1 · 16C', 82, 1344);
  ctx.textAlign = 'right';
  ctx.fillText('SERIAL // SB-002PKT', 942, 1344);
  ctx.globalAlpha = 1;

  return canvas;
}

function renderWideFrontDecal(palette: ShellPalette, gameLabel: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 1648;
  canvas.height = 852;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const t = getToneSet(palette);
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Outer perimeter seam
  ctx.strokeStyle = t.grooveDark;
  ctx.lineWidth = 3.5;
  roundRectPath(ctx, 20, 20, 1608, 812, 86);
  ctx.stroke();
  ctx.strokeStyle = t.grooveLight;
  ctx.lineWidth = 2;
  roundRectPath(ctx, 24, 24, 1600, 804, 82);
  ctx.stroke();

  // Top center cartridge bar
  ctx.fillStyle = t.pillFill;
  roundRectPath(ctx, 514, 28, 620, 42, 14);
  ctx.fill();
  ctx.strokeStyle = t.recessStroke;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = palette.ink;
  ctx.globalAlpha = t.textAlpha;
  ctx.font = '800 19px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CART · ' + gameLabel.slice(0, 20).toUpperCase(), 824, 49);
  ctx.globalAlpha = 1;

  // Brand lockup above screen
  ctx.fillStyle = palette.ink;
  ctx.textAlign = 'left';
  ctx.font = '900 32px system-ui, -apple-system, sans-serif';
  ctx.fillText('SLOPBOY', 404, 102);
  ctx.fillStyle = t.pillFill;
  roundRectPath(ctx, 560, 84, 148, 30, 8);
  ctx.fill();
  ctx.fillStyle = palette.ink;
  ctx.font = '800 18px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('2000 WIDE', 634, 100);

  // PWR capsule top-right of screen
  ctx.fillStyle = t.pillFill;
  roundRectPath(ctx, 1110, 80, 128, 38, 19);
  ctx.fill();
  ctx.strokeStyle = t.recessStroke;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = palette.ink;
  ctx.globalAlpha = t.textAlpha;
  ctx.font = '800 17px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'left';
  ctx.fillText('PWR', 1130, 100);
  ctx.globalAlpha = 1;

  // Left wing D-Pad dish
  ctx.fillStyle = t.recessFill;
  ctx.beginPath();
  ctx.arc(204, 376, 134, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = t.recessStroke;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Left wing SELECT / START captions
  ctx.fillStyle = palette.ink;
  ctx.globalAlpha = t.subtleAlpha;
  ctx.textAlign = 'center';
  ctx.font = '800 16px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('SELECT', 148, 728);
  ctx.fillText('START', 284, 728);

  // Right wing angled A/B recess
  ctx.save();
  ctx.translate(1434, 388);
  ctx.rotate(-0.42);
  ctx.fillStyle = t.recessFill;
  roundRectPath(ctx, -158, -74, 316, 148, 74);
  ctx.fill();
  ctx.strokeStyle = t.recessStroke;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = palette.ink;
  ctx.globalAlpha = t.textAlpha;
  ctx.font = '800 18px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('B', 1358, 514);
  ctx.fillText('A', 1516, 444);

  // Right wing speaker dots
  drawSpeakerDots(ctx, 1446, 654, 4, 3, 24, 6.5, t.isDark);

  // Footer
  ctx.fillStyle = palette.ink;
  ctx.globalAlpha = t.subtleAlpha;
  ctx.font = '700 17px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'left';
  ctx.fillText('WIDESCREEN 3:2 · 16C', 74, 792);
  ctx.textAlign = 'right';
  ctx.fillText('SERIAL // SB-003WDE', 1574, 792);
  ctx.globalAlpha = 1;

  return canvas;
}

function renderFoldBaseDecal(palette: ShellPalette): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 890;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const t = getToneSet(palette);
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = t.grooveDark;
  ctx.lineWidth = 3.5;
  roundRectPath(ctx, 20, 20, 984, 850, 60);
  ctx.stroke();
  ctx.strokeStyle = t.grooveLight;
  ctx.lineWidth = 2;
  roundRectPath(ctx, 24, 24, 976, 842, 56);
  ctx.stroke();

  // Centered clamshell speaker matrix near hinge
  drawSpeakerDots(ctx, 512, 118, 5, 3, 26, 7, t.isDark);

  // D-Pad dish
  ctx.fillStyle = t.recessFill;
  ctx.beginPath();
  ctx.arc(248, 410, 144, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = t.recessStroke;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // A/B angled recess
  ctx.save();
  ctx.translate(766, 410);
  ctx.rotate(-0.34);
  ctx.fillStyle = t.recessFill;
  roundRectPath(ctx, -168, -78, 336, 156, 78);
  ctx.fill();
  ctx.strokeStyle = t.recessStroke;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = palette.ink;
  ctx.globalAlpha = t.textAlpha;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 19px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('B', 686, 540);
  ctx.fillText('A', 862, 474);

  ctx.globalAlpha = t.subtleAlpha;
  ctx.font = '800 18px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('SELECT', 396, 768);
  ctx.fillText('START', 628, 768);

  ctx.font = '700 18px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'left';
  ctx.fillText('CLAMSHELL 32C', 74, 828);
  ctx.textAlign = 'right';
  ctx.fillText('SERIAL // SB-004FSP', 950, 828);
  ctx.globalAlpha = 1;

  return canvas;
}

export function renderFoldLidOuterDecal(palette: ShellPalette): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 824;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const t = getToneSet(palette);
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = t.grooveDark;
  ctx.lineWidth = 4;
  roundRectPath(ctx, 26, 26, 972, 772, 62);
  ctx.stroke();

  // Center brushed metallic emblem plate
  ctx.fillStyle = t.pillFill;
  roundRectPath(ctx, 212, 304, 600, 216, 28);
  ctx.fill();
  ctx.strokeStyle = t.recessStroke;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = palette.ink;
  ctx.globalAlpha = t.textAlpha;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 56px system-ui, -apple-system, sans-serif';
  ctx.fillText('SLOPBOY', 512, 384);
  ctx.font = '800 26px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.globalAlpha = t.subtleAlpha;
  ctx.fillText('FOLD SP · 32 COLOR', 512, 456);
  ctx.globalAlpha = 1;

  return canvas;
}

/** Printed legends on the dark screen bezel matching each handheld generation. */
export function renderBezelDecal(
  deviceProfile: Slopboy3DDeviceProfile = 'slopboy-1000',
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 936;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const meta: Record<Slopboy3DDeviceProfile, { left: string; pill: string; bottom: string }> = {
    'slopboy-1000': {
      left: 'DOT MATRIX · 4-SHADE',
      pill: 'OPTICAL LCD',
      bottom: 'PIXEL POCKET · FOUR SHADES',
    },
    'slopboy-pocket': {
      left: '128×128 · 16-COLOR',
      pill: 'PALMTOP 1:1',
      bottom: 'SLOPBOY POCKET · GEN 02',
    },
    'slopboy-wide': {
      left: '240×160 · 16-COLOR',
      pill: 'WIDESCREEN',
      bottom: 'SLOPBOY 2000 WIDE · 3:2',
    },
    'slopboy-fold': {
      left: '256×192 · 32-COLOR',
      pill: 'CLAMSHELL SP',
      bottom: 'SLOPBOY FOLD SP · 4:3',
    },
  };
  const m = meta[deviceProfile];

  ctx.fillStyle = 'rgba(218, 232, 224, 0.58)';
  ctx.font = '700 22px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(m.left, 54, 54);

  ctx.fillStyle = 'rgba(136, 186, 102, 0.14)';
  roundRectPath(ctx, 744, 32, 226, 44, 12);
  ctx.fill();
  ctx.strokeStyle = 'rgba(176, 224, 126, 0.45)';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.fillStyle = '#c4e896';
  ctx.font = '800 21px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(m.pill, 857, 55);

  ctx.strokeStyle = 'rgba(218, 232, 224, 0.25)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(166, 886);
  ctx.lineTo(248, 886);
  ctx.moveTo(776, 886);
  ctx.lineTo(858, 886);
  ctx.stroke();

  ctx.fillStyle = 'rgba(218, 232, 224, 0.62)';
  ctx.font = '700 21px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(m.bottom, 512, 887);

  return canvas;
}

/** Crisp directional arrows + concave center dimple for the 3D D-Pad surface. */
export function renderDpadDecal(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.clearRect(0, 0, 512, 512);

  ctx.strokeStyle = 'rgba(255,255,255,0.09)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(186, 186); ctx.lineTo(326, 186);
  ctx.moveTo(186, 326); ctx.lineTo(326, 326);
  ctx.moveTo(186, 186); ctx.lineTo(186, 326);
  ctx.moveTo(326, 186); ctx.lineTo(326, 326);
  ctx.stroke();

  const grad = ctx.createRadialGradient(246, 246, 6, 256, 256, 52);
  grad.addColorStop(0, 'rgba(0,0,0,0.46)');
  grad.addColorStop(0.75, 'rgba(0,0,0,0.22)');
  grad.addColorStop(1, 'rgba(255,255,255,0.08)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(256, 256, 48, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(240, 246, 242, 0.88)';
  const drawTri = (cx: number, cy: number, rot: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.moveTo(0, -20);
    ctx.lineTo(18, 14);
    ctx.lineTo(-18, 14);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };
  drawTri(256, 94, 0);
  drawTri(256, 418, Math.PI);
  drawTri(94, 256, -Math.PI / 2);
  drawTri(418, 256, Math.PI / 2);

  return canvas;
}

/** Crisp white A or B cap legend printed directly on the circular face button. */
export function renderFaceButtonCap(letter: 'A' | 'B'): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.clearRect(0, 0, 256, 256);

  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(128, 128, 108, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = 'rgba(255, 252, 248, 0.94)';
  ctx.font = '800 108px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(letter, 128, 134);

  return canvas;
}

export function renderBackDecal(
  palette: ShellPalette,
  deviceProfile: Slopboy3DDeviceProfile = 'slopboy-1000',
): HTMLCanvasElement {
  const isWide = deviceProfile === 'slopboy-wide';
  const isFold = deviceProfile === 'slopboy-fold';
  const canvas = document.createElement('canvas');
  canvas.width = isWide ? 1648 : 1024;
  canvas.height = isWide ? 852 : isFold ? 890 : deviceProfile === 'slopboy-pocket' ? 1408 : 1648;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const isDark = shellLuminance(palette.shell) < 0.22;
  const seamStroke = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.14)';
  const bayFill = isDark ? 'rgba(0,0,0,0.28)' : 'rgba(0,0,0,0.09)';
  const doorFill = isDark ? 'rgba(0,0,0,0.20)' : 'rgba(0,0,0,0.05)';
  const doorStroke = isDark ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.20)';

  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  ctx.strokeStyle = seamStroke;
  ctx.lineWidth = 4;
  roundRectPath(ctx, 26, 26, W - 52, H - 52, isWide ? 84 : 68);
  ctx.stroke();

  const screws: Array<[number, number]> = [
    [96, 100], [W - 96, 100], [96, H - 100], [W - 96, H - 100],
  ];
  for (const [sx, sy] of screws) {
    ctx.fillStyle = isDark ? 'rgba(0,0,0,0.45)' : 'rgba(0,0,0,0.22)';
    ctx.beginPath();
    ctx.arc(sx, sy, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.28)' : 'rgba(0,0,0,0.42)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(sx - 9, sy); ctx.lineTo(sx + 9, sy);
    ctx.moveTo(sx, sy - 9); ctx.lineTo(sx, sy + 9);
    ctx.stroke();
  }

  const specs: Record<Slopboy3DDeviceProfile, { model: string; display: string }> = {
    'slopboy-1000': { model: 'SLOPBOY 1000 · MODEL SB-001', display: 'DISPLAY: 160×144 · 4 INDEXED SHADES' },
    'slopboy-pocket': { model: 'SLOPBOY POCKET · MODEL SB-002', display: 'DISPLAY: 128×128 · 16 INDEXED COLORS' },
    'slopboy-wide': { model: 'SLOPBOY 2000 WIDE · MODEL SB-003', display: 'DISPLAY: 240×160 · 16 INDEXED COLORS' },
    'slopboy-fold': { model: 'SLOPBOY FOLD SP · MODEL SB-004', display: 'DISPLAY: 256×192 · 32 INDEXED COLORS' },
  };
  const sp = specs[deviceProfile];

  if (isWide) {
    // Center cartridge bay
    ctx.fillStyle = bayFill;
    roundRectPath(ctx, 540, 44, 568, 396, 26);
    ctx.fill();

    // Spec sticker below cartridge bay
    ctx.fillStyle = 'rgba(20, 34, 36, 0.92)';
    roundRectPath(ctx, 524, 482, 600, 174, 18);
    ctx.fill();
    ctx.strokeStyle = 'rgba(209, 233, 157, 0.36)';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = '#d1e99d';
    ctx.font = '800 22px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(sp.model, 824, 532);
    ctx.fillStyle = '#d8e4db';
    ctx.font = '700 17px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(sp.display, 824, 574);
    ctx.fillStyle = '#9bb2a7';
    ctx.font = '700 15px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText('IMAGINARY HANDHELDS · REAL TINY GAMES', 824, 616);

    // Side battery doors
    ctx.strokeStyle = doorStroke;
    ctx.lineWidth = 4;
    ctx.fillStyle = doorFill;
    roundRectPath(ctx, 118, 224, 330, 420, 26);
    ctx.fill();
    ctx.stroke();
    roundRectPath(ctx, 1200, 224, 330, 420, 26);
    ctx.fill();
    ctx.stroke();
    return canvas;
  }

  if (isFold) {
    // Rear cartridge bay + spec sticker on lower clamshell underside
    ctx.fillStyle = bayFill;
    roundRectPath(ctx, 212, 46, 600, 360, 24);
    ctx.fill();

    ctx.fillStyle = 'rgba(20, 34, 36, 0.92)';
    roundRectPath(ctx, 212, 456, 600, 174, 18);
    ctx.fill();
    ctx.strokeStyle = 'rgba(209, 233, 157, 0.36)';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = '#d1e99d';
    ctx.font = '800 22px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(sp.model, 512, 506);
    ctx.fillStyle = '#d8e4db';
    ctx.font = '700 17px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(sp.display, 512, 548);
    ctx.fillStyle = '#9bb2a7';
    ctx.font = '700 15px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText('RECHARGEABLE IMAGINARY LI-ION PACK', 512, 590);
    return canvas;
  }

  // Vertical slabs (Slopboy 1000 & Pocket)
  const bayH = deviceProfile === 'slopboy-pocket' ? 460 : 560;
  const stickerY = deviceProfile === 'slopboy-pocket' ? 554 : 668;
  const doorY = deviceProfile === 'slopboy-pocket' ? 780 : 916;
  const doorH = H - doorY - 120;

  ctx.fillStyle = bayFill;
  roundRectPath(ctx, 186, 48, 652, bayH, 28);
  ctx.fill();

  ctx.fillStyle = 'rgba(20, 34, 36, 0.92)';
  roundRectPath(ctx, 212, stickerY, 600, 178, 18);
  ctx.fill();
  ctx.strokeStyle = 'rgba(209, 233, 157, 0.36)';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#d1e99d';
  ctx.font = '800 24px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(sp.model, 512, stickerY + 50);
  ctx.fillStyle = '#d8e4db';
  ctx.font = '700 18px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(sp.display, 512, stickerY + 92);
  ctx.fillStyle = '#9bb2a7';
  ctx.font = '700 16px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('IMAGINARY HANDHELDS · REAL TINY GAMES', 512, stickerY + 136);

  ctx.strokeStyle = doorStroke;
  ctx.lineWidth = 4;
  ctx.fillStyle = doorFill;
  roundRectPath(ctx, 196, doorY, 632, doorH, 30);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isDark ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.16)';
  for (let i = 0; i < 4; i++) {
    roundRectPath(ctx, 430, doorY + 40 + i * 16, 164, 7, 4);
    ctx.fill();
  }
  ctx.fillStyle = palette.ink;
  ctx.globalAlpha = isDark ? 0.68 : 0.50;
  ctx.font = '800 20px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('▼ OPEN · 2×AA IMAGINARY', 512, doorY + 138);
  ctx.globalAlpha = 1;

  return canvas;
}

export function renderCartridgeLabel(
  title: string,
  accent: string,
  deviceProfile: Slopboy3DDeviceProfile = 'slopboy-1000',
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.fillStyle = '#243538';
  ctx.fillRect(0, 0, 512, 512);

  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  for (let i = 0; i < 4; i++) {
    roundRectPath(ctx, 56, 26 + i * 22, 400, 10, 5);
    ctx.fill();
  }

  const grad = ctx.createLinearGradient(0, 130, 512, 470);
  grad.addColorStop(0, accent);
  grad.addColorStop(1, '#1b2e31');
  ctx.fillStyle = grad;
  roundRectPath(ctx, 48, 132, 416, 332, 22);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = '#edf4e5';
  ctx.textAlign = 'center';
  ctx.font = '900 34px system-ui, -apple-system, sans-serif';
  ctx.fillText(title.slice(0, 18).toUpperCase(), 256, 286);

  const labelByDevice: Record<Slopboy3DDeviceProfile, string> = {
    'slopboy-1000': 'SLOPBOY 1000 CARTRIDGE',
    'slopboy-pocket': 'SLOPBOY POCKET CARTRIDGE',
    'slopboy-wide': 'SLOPBOY 2000 WIDE CART',
    'slopboy-fold': 'SLOPBOY FOLD SP CARTRIDGE',
  };

  ctx.fillStyle = '#d1e99d';
  ctx.font = '800 19px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(labelByDevice[deviceProfile], 256, 344);
  ctx.fillStyle = 'rgba(237,244,229,0.72)';
  ctx.font = '700 16px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('▲ INSERT THIS SIDE UP', 256, 422);

  return canvas;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
