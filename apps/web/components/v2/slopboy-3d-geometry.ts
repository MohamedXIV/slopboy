/**
 * Procedural 3D mesh builders & lightweight column-major mat4 math for Slopboy 1000.
 * Zero external dependencies — works fully offline in PWA mode.
 */

export type Mat4 = Float32Array;

export interface MeshData {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint16Array;
}

export function mat4Identity(): Mat4 {
  const m = new Float32Array(16);
  m[0] = 1; m[5] = 1; m[10] = 1; m[15] = 1;
  return m;
}

export function mat4Multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
    out[c * 4]     = a[0] * b0 + a[4] * b1 + a[8]  * b2 + a[12] * b3;
    out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9]  * b2 + a[13] * b3;
    out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

export function mat4Perspective(fovRad: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan(fovRad / 2);
  const nf = 1 / (near - far);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = (far + near) * nf;
  m[11] = -1;
  m[14] = 2 * far * near * nf;
  return m;
}

export function mat4LookAt(eye: [number, number, number], target: [number, number, number]): Mat4 {
  let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
  const zLen = Math.hypot(zx, zy, zz) || 1;
  zx /= zLen; zy /= zLen; zz /= zLen;

  // Right vector = cross(up=(0,1,0), z) = (zz, 0, -zx)
  let xx = zz, xy = 0, xz = -zx;
  const xLen = Math.hypot(xx, xy, xz) || 1;
  xx /= xLen; xy /= xLen; xz /= xLen;

  // True up vector = cross(z, x)
  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  const m = new Float32Array(16);
  m[0] = xx; m[4] = xy; m[8]  = xz; m[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  m[1] = yx; m[5] = yy; m[9]  = yz; m[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  m[2] = zx; m[6] = zy; m[10] = zz; m[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  m[15] = 1;
  return m;
}

export function mat4Translate(x: number, y: number, z: number): Mat4 {
  const m = mat4Identity();
  m[12] = x; m[13] = y; m[14] = z;
  return m;
}

export function mat4RotateX(rad: number): Mat4 {
  const c = Math.cos(rad), s = Math.sin(rad);
  const m = mat4Identity();
  m[5] = c; m[6] = s; m[9] = -s; m[10] = c;
  return m;
}

export function mat4RotateY(rad: number): Mat4 {
  const c = Math.cos(rad), s = Math.sin(rad);
  const m = mat4Identity();
  m[0] = c; m[2] = -s; m[8] = s; m[10] = c;
  return m;
}

export function mat4RotateZ(rad: number): Mat4 {
  const c = Math.cos(rad), s = Math.sin(rad);
  const m = mat4Identity();
  m[0] = c; m[1] = s; m[4] = -s; m[5] = c;
  return m;
}

function roundedRectProfile(w: number, h: number, r: number, cornerSteps: number): Array<[number, number, number, number]> {
  const hw = w / 2 - r;
  const hh = h / 2 - r;
  const corners: Array<[number, number, number, number]> = [
    [hw, hh, 0, Math.PI / 2],
    [-hw, hh, Math.PI / 2, Math.PI],
    [-hw, -hh, Math.PI, Math.PI * 1.5],
    [hw, -hh, Math.PI * 1.5, Math.PI * 2],
  ];
  const pts: Array<[number, number, number, number]> = [];
  for (const [cx, cy, a0, a1] of corners) {
    for (let i = 0; i <= cornerSteps; i++) {
      const a = a0 + ((a1 - a0) * i) / cornerSteps;
      const nx = Math.cos(a);
      const ny = Math.sin(a);
      pts.push([cx + nx * r, cy + ny * r, nx, ny]);
    }
  }
  return pts;
}

/** Builds a crisp beveled rounded-rectangle solid centered at origin. */
export function createRoundedBox(
  w: number,
  h: number,
  d: number,
  radius: number,
  bevel = 0.02,
  cornerSteps = 6
): MeshData {
  const r = Math.min(radius, w / 2 - 0.002, h / 2 - 0.002);
  const b = Math.min(bevel, r * 0.85, d / 2 - 0.002);
  const hd = d / 2;

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const rings: Array<{z: number; inset: number; nz: number; nxy: number}> = [
    {z: hd, inset: b, nz: 1, nxy: 0},
    {z: hd - b * 0.29, inset: b * 0.29, nz: 0.707, nxy: 0.707},
    {z: hd - b, inset: 0, nz: 0, nxy: 1},
    {z: -hd + b, inset: 0, nz: 0, nxy: 1},
    {z: -hd + b * 0.29, inset: b * 0.29, nz: -0.707, nxy: 0.707},
    {z: -hd, inset: b, nz: -1, nxy: 0},
  ];

  const baseProfile = roundedRectProfile(w, h, r, cornerSteps);
  const ringCount = baseProfile.length;

  for (const ring of rings) {
    for (const [x, y, nx, ny] of baseProfile) {
      const rx = x - nx * ring.inset;
      const ry = y - ny * ring.inset;
      positions.push(rx, ry, ring.z);
      normals.push(nx * ring.nxy, ny * ring.nxy, ring.nz);
      uvs.push(rx / w + 0.5, 0.5 - ry / h);
    }
  }

  for (let rIdx = 0; rIdx < rings.length - 1; rIdx++) {
    const rowA = rIdx * ringCount;
    const rowB = (rIdx + 1) * ringCount;
    for (let i = 0; i < ringCount; i++) {
      const next = (i + 1) % ringCount;
      indices.push(rowA + i, rowB + i, rowA + next);
      indices.push(rowA + next, rowB + i, rowB + next);
    }
  }

  // Front cap (+Z)
  const frontCenter = positions.length / 3;
  positions.push(0, 0, hd);
  normals.push(0, 0, 1);
  uvs.push(0.5, 0.5);
  const frontStart = positions.length / 3;
  for (const [x, y, nx, ny] of baseProfile) {
    const rx = x - nx * b;
    const ry = y - ny * b;
    positions.push(rx, ry, hd);
    normals.push(0, 0, 1);
    uvs.push(rx / w + 0.5, 0.5 - ry / h);
  }
  for (let i = 0; i < ringCount; i++) {
    const next = (i + 1) % ringCount;
    indices.push(frontCenter, frontStart + i, frontStart + next);
  }

  // Back cap (-Z)
  const backCenter = positions.length / 3;
  positions.push(0, 0, -hd);
  normals.push(0, 0, -1);
  uvs.push(0.5, 0.5);
  const backStart = positions.length / 3;
  for (const [x, y, nx, ny] of baseProfile) {
    const rx = x - nx * b;
    const ry = y - ny * b;
    positions.push(rx, ry, -hd);
    normals.push(0, 0, -1);
    uvs.push(0.5 - rx / w, 0.5 - ry / h);
  }
  for (let i = 0; i < ringCount; i++) {
    const next = (i + 1) % ringCount;
    indices.push(backCenter, backStart + next, backStart + i);
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    uvs: new Float32Array(uvs),
    indices: new Uint16Array(indices),
  };
}

/** Builds a beveled cylinder along the Z axis (for A/B face buttons, PWR LED, D-pad well). */
export function createBeveledCylinder(
  radius: number,
  depth: number,
  bevel = 0.015,
  segments = 32
): MeshData {
  const b = Math.min(bevel, radius * 0.4, depth * 0.4);
  const hd = depth / 2;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const rings = [
    {z: hd, r: radius - b, nz: 1, nr: 0},
    {z: hd - b * 0.3, r: radius - b * 0.3, nz: 0.707, nr: 0.707},
    {z: hd - b, r: radius, nz: 0, nr: 1},
    {z: -hd, r: radius, nz: 0, nr: 1},
  ];

  for (const ring of rings) {
    for (let i = 0; i < segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      positions.push(c * ring.r, s * ring.r, ring.z);
      normals.push(c * ring.nr, s * ring.nr, ring.nz);
      uvs.push(c * 0.5 + 0.5, 0.5 - s * 0.5);
    }
  }

  for (let rIdx = 0; rIdx < rings.length - 1; rIdx++) {
    const rowA = rIdx * segments;
    const rowB = (rIdx + 1) * segments;
    for (let i = 0; i < segments; i++) {
      const next = (i + 1) % segments;
      indices.push(rowA + i, rowB + i, rowA + next);
      indices.push(rowA + next, rowB + i, rowB + next);
    }
  }

  const topCenter = positions.length / 3;
  positions.push(0, 0, hd);
  normals.push(0, 0, 1);
  uvs.push(0.5, 0.5);
  const topStart = positions.length / 3;
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    positions.push(c * (radius - b), s * (radius - b), hd);
    normals.push(0, 0, 1);
    uvs.push(c * 0.5 + 0.5, 0.5 - s * 0.5);
  }
  for (let i = 0; i < segments; i++) {
    const next = (i + 1) % segments;
    indices.push(topCenter, topStart + i, topStart + next);
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    uvs: new Float32Array(uvs),
    indices: new Uint16Array(indices),
  };
}

/** Builds a textured quad facing +Z (or -Z when flipZ is true). */
export function createQuad(w: number, h: number, flipZ = false): MeshData {
  const hw = w / 2, hh = h / 2;
  const nz = flipZ ? -1 : 1;
  const positions = flipZ
    ? new Float32Array([hw, -hh, 0, -hw, -hh, 0, -hw, hh, 0, hw, hh, 0])
    : new Float32Array([-hw, -hh, 0, hw, -hh, 0, hw, hh, 0, -hw, hh, 0]);
  const normals = new Float32Array([0, 0, nz, 0, 0, nz, 0, 0, nz, 0, 0, nz]);
  const uvs = new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]);
  const indices = new Uint16Array([0, 1, 2, 0, 2, 3]);
  return {positions, normals, uvs, indices};
}
