/**
 * High-resolution procedural Canvas decals for the Slopboy 1000 3D handheld.
 * Matches the visual details of the flagship 2D shell: branding, bezel labels,
 * speaker grille, rear cartridge bay, battery cover, and serial plates.
 */

export interface ShellPalette {
  shell: string;
  ink: string;
  face: string;
}

export function renderFrontDecal(palette: ShellPalette, gameLabel: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1648;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Subtle recessed hairline frame matching .v2-hardware-body::before
  ctx.strokeStyle = 'rgba(0,0,0,0.12)';
  ctx.lineWidth = 4;
  roundRectPath(ctx, 26, 26, 972, 1596, 86);
  ctx.stroke();

  // Top cartridge slot lip
  ctx.fillStyle = 'rgba(0,0,0,0.10)';
  roundRectPath(ctx, 136, 18, 752, 46, 16);
  ctx.fill();
  ctx.fillStyle = palette.ink;
  ctx.globalAlpha = 0.65;
  ctx.font = '800 22px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CART · ' + gameLabel.slice(0, 22).toUpperCase(), 512, 42);
  ctx.globalAlpha = 1;

  // Brand lockup: SLOPBOY 1000 POCKET SYSTEM
  ctx.fillStyle = palette.ink;
  ctx.textAlign = 'left';
  ctx.font = '900 48px system-ui, -apple-system, sans-serif';
  ctx.fillText('SLOPBOY', 86, 134);

  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  roundRectPath(ctx, 314, 112, 82, 34, 8);
  ctx.fill();
  ctx.fillStyle = palette.ink;
  ctx.font = '800 22px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('1000', 355, 130);

  ctx.textAlign = 'left';
  ctx.globalAlpha = 0.58;
  ctx.font = '800 20px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('POCKET SYSTEM', 412, 131);
  ctx.globalAlpha = 1;

  // Power badge capsule around the 3D LED
  ctx.fillStyle = 'rgba(0,0,0,0.11)';
  roundRectPath(ctx, 796, 108, 140, 44, 22);
  ctx.fill();
  ctx.fillStyle = palette.ink;
  ctx.globalAlpha = 0.72;
  ctx.font = '800 21px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'left';
  ctx.fillText('PWR', 820, 131);
  ctx.globalAlpha = 1;

  // Labels under D-Pad and face buttons
  ctx.fillStyle = palette.ink;
  ctx.globalAlpha = 0.58;
  ctx.textAlign = 'center';
  ctx.font = '800 21px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('DIRECTIONAL', 262, 1286);

  // Oval recess behind A/B buttons
  ctx.save();
  ctx.translate(756, 1106);
  ctx.rotate(-0.32);
  ctx.fillStyle = 'rgba(0,0,0,0.09)';
  roundRectPath(ctx, -186, -86, 372, 172, 86);
  ctx.fill();
  ctx.restore();

  ctx.globalAlpha = 0.65;
  ctx.fillText('B', 666, 1252);
  ctx.fillText('A', 848, 1180);

  // SELECT / START labels
  ctx.globalAlpha = 0.62;
  ctx.font = '800 19px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('SELECT', 376, 1468);
  ctx.fillText('START', 554, 1468);

  // 6 angled speaker grille slots
  ctx.save();
  ctx.translate(822, 1418);
  ctx.rotate(-0.32);
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(0,0,0,0.34)';
  for (let i = 0; i < 6; i++) {
    roundRectPath(ctx, -90 + i * 32, -38, 13, 76, 6);
    ctx.fill();
  }
  ctx.restore();

  // Footer serial etching
  ctx.fillStyle = palette.ink;
  ctx.globalAlpha = 0.48;
  ctx.font = '700 19px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'left';
  ctx.fillText('GEN 01 · POCKET', 86, 1564);
  ctx.textAlign = 'right';
  ctx.fillText('SERIAL // SB-001000', 938, 1564);
  ctx.globalAlpha = 1;

  return canvas;
}

export function renderBackDecal(palette: ShellPalette): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1648;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Outer perimeter seam
  ctx.strokeStyle = 'rgba(0,0,0,0.14)';
  ctx.lineWidth = 4;
  roundRectPath(ctx, 30, 30, 964, 1588, 84);
  ctx.stroke();

  // Corner screw heads
  const screws: Array<[number, number]> = [
    [98, 108], [926, 108], [98, 1534], [926, 1534],
  ];
  for (const [sx, sy] of screws) {
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath();
    ctx.arc(sx, sy, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.42)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(sx - 10, sy);
    ctx.lineTo(sx + 10, sy);
    ctx.moveTo(sx, sy - 10);
    ctx.lineTo(sx, sy + 10);
    ctx.stroke();
  }

  // Cartridge bay outline on upper back
  ctx.fillStyle = 'rgba(0,0,0,0.09)';
  roundRectPath(ctx, 186, 48, 652, 560, 28);
  ctx.fill();

  // Center regulatory / hardware spec sticker
  ctx.fillStyle = 'rgba(20, 34, 36, 0.88)';
  roundRectPath(ctx, 212, 668, 600, 178, 18);
  ctx.fill();
  ctx.strokeStyle = 'rgba(209, 233, 157, 0.32)';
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
  ctx.strokeStyle = 'rgba(0,0,0,0.20)';
  ctx.lineWidth = 4;
  ctx.fillStyle = 'rgba(0,0,0,0.05)';
  roundRectPath(ctx, 196, 916, 632, 594, 30);
  ctx.fill();
  ctx.stroke();

  // Battery door grip ridges & arrow
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  for (let i = 0; i < 4; i++) {
    roundRectPath(ctx, 430, 956 + i * 16, 164, 7, 4);
    ctx.fill();
  }
  ctx.fillStyle = palette.ink;
  ctx.globalAlpha = 0.5;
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
