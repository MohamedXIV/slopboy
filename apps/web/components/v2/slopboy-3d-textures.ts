/**
 * High-resolution procedural Canvas decals for the Slopboy 1000 3D handheld.
 * Faithfully mirrors the flagship 2D shell: perimeter groove, top cart bar with
 * detents, branding, optical LCD bezel typography, D-pad arrows & center dimple,
 * A/B cap legends, speaker grille, rear cartridge bay, battery cover, and serial plates.
 * Automatically adapts engraving contrast for light and dark shell finishes.
 */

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

export function renderFrontDecal(palette: ShellPalette, gameLabel: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1648;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const isDark = shellLuminance(palette.shell) < 0.22;
  const grooveDark = isDark ? 'rgba(0,0,0,0.34)' : 'rgba(0,0,0,0.14)';
  const grooveLight = isDark ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.28)';
  const recessFill = isDark ? 'rgba(0,0,0,0.26)' : 'rgba(0,0,0,0.08)';
  const pillFill = isDark ? 'rgba(0,0,0,0.28)' : 'rgba(0,0,0,0.11)';
  const recessStroke = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.10)';
  const textAlpha = isDark ? 0.84 : 0.64;
  const subtleAlpha = isDark ? 0.72 : 0.54;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Crisp inner perimeter seam matching the 2D shell lip
  ctx.strokeStyle = grooveDark;
  ctx.lineWidth = 3.5;
  roundRectPath(ctx, 22, 22, 980, 1604, 72);
  ctx.stroke();
  ctx.strokeStyle = grooveLight;
  ctx.lineWidth = 2;
  roundRectPath(ctx, 26, 26, 972, 1596, 68);
  ctx.stroke();

  // Top cartridge slot recessed bar with left/right detent notches
  ctx.fillStyle = pillFill;
  roundRectPath(ctx, 118, 28, 788, 48, 16);
  ctx.fill();
  ctx.strokeStyle = recessStroke;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Left & right detent notches inside the top cartridge bar
  ctx.fillStyle = isDark ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.22)';
  roundRectPath(ctx, 154, 48, 62, 8, 4);
  ctx.fill();
  roundRectPath(ctx, 808, 48, 62, 8, 4);
  ctx.fill();

  ctx.fillStyle = palette.ink;
  ctx.globalAlpha = textAlpha;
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

  ctx.fillStyle = pillFill;
  roundRectPath(ctx, 304, 123, 84, 34, 8);
  ctx.fill();
  if (isDark) {
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  ctx.fillStyle = palette.ink;
  ctx.font = '800 22px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('1000', 346, 141);

  ctx.textAlign = 'left';
  ctx.globalAlpha = subtleAlpha;
  ctx.font = '700 20px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('POCKET SYSTEM', 406, 142);
  ctx.globalAlpha = 1;

  // Power badge capsule around the 3D LED
  ctx.fillStyle = pillFill;
  roundRectPath(ctx, 796, 118, 144, 46, 23);
  ctx.fill();
  ctx.strokeStyle = recessStroke;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = palette.ink;
  ctx.globalAlpha = textAlpha;
  ctx.font = '800 20px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'left';
  ctx.fillText('PWR', 820, 142);
  ctx.globalAlpha = 1;

  // Subtle recessed circular dish behind D-Pad
  ctx.fillStyle = recessFill;
  ctx.beginPath();
  ctx.arc(262, 1126, 158, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = recessStroke;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Label under D-Pad
  ctx.fillStyle = palette.ink;
  ctx.globalAlpha = subtleAlpha;
  ctx.textAlign = 'center';
  ctx.font = '700 19px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('DIRECTIONAL', 262, 1318);

  // Angled pill recess behind A/B buttons
  ctx.save();
  ctx.translate(756, 1114);
  ctx.rotate(-0.34);
  ctx.fillStyle = recessFill;
  roundRectPath(ctx, -184, -84, 368, 168, 84);
  ctx.fill();
  ctx.strokeStyle = recessStroke;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.restore();

  // Etched B and A labels tucked below each button inside/beside the pill
  ctx.globalAlpha = textAlpha;
  ctx.font = '800 20px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('B', 680, 1254);
  ctx.fillText('A', 862, 1182);

  // SELECT / START labels positioned cleanly underneath the tilted rubber pills
  ctx.globalAlpha = subtleAlpha;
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
    ctx.fillStyle = isDark ? 'rgba(0,0,0,0.68)' : 'rgba(0,0,0,0.52)';
    roundRectPath(ctx, sx, -38, 13, 76, 6.5);
    ctx.fill();
    ctx.fillStyle = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.22)';
    roundRectPath(ctx, sx + 11, -34, 3, 68, 1.5);
    ctx.fill();
  }
  ctx.restore();

  // Footer serial etching (no 2.0 branding)
  ctx.fillStyle = palette.ink;
  ctx.globalAlpha = subtleAlpha;
  ctx.font = '700 19px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'left';
  ctx.fillText('GEN 01 · POCKET', 82, 1572);
  ctx.textAlign = 'right';
  ctx.fillText('SERIAL // SB-001000', 942, 1572);
  ctx.globalAlpha = 1;

  return canvas;
}

/** Printed legends on the dark screen bezel matching the 2D version. */
export function renderBezelDecal(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 936;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Top-left: DOT MATRIX · 4-SHADE
  ctx.fillStyle = 'rgba(218, 232, 224, 0.58)';
  ctx.font = '700 22px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('DOT MATRIX · 4-SHADE', 54, 54);

  // Top-right: OPTICAL LCD pill badge
  ctx.fillStyle = 'rgba(136, 186, 102, 0.14)';
  roundRectPath(ctx, 760, 32, 210, 44, 12);
  ctx.fill();
  ctx.strokeStyle = 'rgba(176, 224, 126, 0.45)';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.fillStyle = '#c4e896';
  ctx.font = '800 21px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('OPTICAL LCD', 865, 55);

  // Bottom-center: — PIXEL POCKET · FOUR SHADES —
  ctx.strokeStyle = 'rgba(218, 232, 224, 0.25)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(196, 886);
  ctx.lineTo(278, 886);
  ctx.moveTo(746, 886);
  ctx.lineTo(828, 886);
  ctx.stroke();

  ctx.fillStyle = 'rgba(218, 232, 224, 0.62)';
  ctx.font = '700 21px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('PIXEL POCKET · FOUR SHADES', 512, 887);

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

  // Subtle ridge dividers around center square
  ctx.strokeStyle = 'rgba(255,255,255,0.09)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(186, 186); ctx.lineTo(326, 186);
  ctx.moveTo(186, 326); ctx.lineTo(326, 326);
  ctx.moveTo(186, 186); ctx.lineTo(186, 326);
  ctx.moveTo(326, 186); ctx.lineTo(326, 326);
  ctx.stroke();

  // Concave center circular dimple
  const grad = ctx.createRadialGradient(246, 246, 6, 256, 256, 52);
  grad.addColorStop(0, 'rgba(0,0,0,0.46)');
  grad.addColorStop(0.75, 'rgba(0,0,0,0.22)');
  grad.addColorStop(1, 'rgba(255,255,255,0.08)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(256, 256, 48, 0, Math.PI * 2);
  ctx.fill();

  // Four crisp white directional triangles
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

  // Subtle top highlight ring on button cap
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

export function renderBackDecal(palette: ShellPalette): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1648;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const isDark = shellLuminance(palette.shell) < 0.22;
  const seamStroke = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.14)';
  const bayFill = isDark ? 'rgba(0,0,0,0.28)' : 'rgba(0,0,0,0.09)';
  const doorFill = isDark ? 'rgba(0,0,0,0.20)' : 'rgba(0,0,0,0.05)';
  const doorStroke = isDark ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.20)';

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Outer perimeter seam
  ctx.strokeStyle = seamStroke;
  ctx.lineWidth = 4;
  roundRectPath(ctx, 26, 26, 972, 1596, 72);
  ctx.stroke();

  // Corner screw heads
  const screws: Array<[number, number]> = [
    [98, 108], [926, 108], [98, 1534], [926, 1534],
  ];
  for (const [sx, sy] of screws) {
    ctx.fillStyle = isDark ? 'rgba(0,0,0,0.45)' : 'rgba(0,0,0,0.22)';
    ctx.beginPath();
    ctx.arc(sx, sy, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.28)' : 'rgba(0,0,0,0.42)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(sx - 10, sy);
    ctx.lineTo(sx + 10, sy);
    ctx.moveTo(sx, sy - 10);
    ctx.lineTo(sx, sy + 10);
    ctx.stroke();
  }

  // Cartridge bay outline on upper back
  ctx.fillStyle = bayFill;
  roundRectPath(ctx, 186, 48, 652, 560, 28);
  ctx.fill();

  // Center regulatory / hardware spec sticker
  ctx.fillStyle = 'rgba(20, 34, 36, 0.92)';
  roundRectPath(ctx, 212, 668, 600, 178, 18);
  ctx.fill();
  ctx.strokeStyle = 'rgba(209, 233, 157, 0.36)';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#d1e99d';
  ctx.font = '800 24px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('SLOPBOY 1000 · MODEL SB-001', 512, 718);
  ctx.fillStyle = '#d8e4db';
  ctx.font = '700 18px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('DISPLAY: 160×144 · 4 INDEXED SHADES', 512, 760);
  ctx.fillStyle = '#9bb2a7';
  ctx.font = '700 16px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('IMAGINARY HANDHELDS · REAL TINY GAMES', 512, 804);

  // Lower battery compartment door
  ctx.strokeStyle = doorStroke;
  ctx.lineWidth = 4;
  ctx.fillStyle = doorFill;
  roundRectPath(ctx, 196, 916, 632, 594, 30);
  ctx.fill();
  ctx.stroke();

  // Battery door grip ridges & arrow
  ctx.fillStyle = isDark ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.16)';
  for (let i = 0; i < 4; i++) {
    roundRectPath(ctx, 430, 956 + i * 16, 164, 7, 4);
    ctx.fill();
  }
  ctx.fillStyle = palette.ink;
  ctx.globalAlpha = isDark ? 0.68 : 0.50;
  ctx.font = '800 20px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('▼ OPEN · 2×AA IMAGINARY', 512, 1054);
  ctx.globalAlpha = 1;

  return canvas;
}

export function renderCartridgeLabel(title: string, accent: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.fillStyle = '#243538';
  ctx.fillRect(0, 0, 512, 512);

  // Top grip grooves
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  for (let i = 0; i < 4; i++) {
    roundRectPath(ctx, 56, 26 + i * 22, 400, 10, 5);
    ctx.fill();
  }

  // Printed cartridge art label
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

  ctx.fillStyle = '#d1e99d';
  ctx.font = '800 19px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('SLOPBOY 1000 CARTRIDGE', 256, 344);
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
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
