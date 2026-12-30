'use client';

import {
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import {
  createBeveledCylinder,
  createQuad,
  createRoundedBox,
  mat4LookAt,
  mat4Multiply,
  mat4Perspective,
  mat4RotateX,
  mat4RotateY,
  mat4RotateZ,
  mat4Translate,
  type Mat4,
  type MeshData,
} from './slopboy-3d-geometry';
import {
  renderBackDecal,
  renderBezelDecal,
  renderCartridgeLabel,
  renderDpadDecal,
  renderFaceButtonCap,
  renderFoldLidOuterDecal,
  renderFrontDecal,
  shellLuminance,
  type ShellPalette,
  type Slopboy3DDeviceProfile,
} from './slopboy-3d-textures';

const VERT_SRC = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNorm;
layout(location = 2) in vec2 aUv;

uniform mat4 uProjection;
uniform mat4 uView;
uniform mat4 uModel;

out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUv;

void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(uModel) * aNorm);
  vUv = aUv;
  gl_Position = uProjection * uView * wp;
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vUv;

uniform vec3 uCameraPos;
uniform vec4 uColor;
uniform vec3 uShadowTint;
uniform float uRoughness;
uniform float uEmissive;
uniform int uUseTexture;
uniform sampler2D uTexture;

out vec4 fragColor;

void main() {
  vec4 base = uColor;
  if (uUseTexture == 1) {
    vec4 tex = texture(uTexture, vUv);
    if (tex.a < 0.02) discard;
    base = vec4(tex.rgb * uColor.rgb, tex.a * uColor.a);
  }

  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCameraPos - vWorldPos);

  // Calibrated 3-point studio lighting preserving each shell finish
  vec3 L1 = normalize(vec3(2.4, 3.4, 4.4));
  vec3 L2 = normalize(vec3(-3.2, 1.0, 2.6));
  vec3 L3 = normalize(vec3(0.3, 2.0, -4.2));

  float diff1 = max(dot(N, L1), 0.0);
  float diff2 = max(dot(N, L2), 0.0);
  float diff3 = max(dot(N, L3), 0.0);

  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);
  float shininess = mix(84.0, 12.0, clamp(uRoughness, 0.05, 1.0));
  float specStrength = mix(0.34, 0.04, clamp(uRoughness, 0.05, 1.0));
  float spec1 = pow(max(dot(N, H1), 0.0), shininess) * specStrength;
  float spec2 = pow(max(dot(N, H2), 0.0), shininess * 0.6) * specStrength * 0.4;
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.4) * (0.11 * (1.0 - uRoughness * 0.55));

  vec3 hemi = mix(uShadowTint, vec3(0.40, 0.42, 0.40), N.y * 0.5 + 0.5);
  vec3 lit = base.rgb * (hemi + diff1 * vec3(0.56, 0.55, 0.52) + diff2 * vec3(0.18, 0.21, 0.23) + diff3 * vec3(0.26, 0.30, 0.28));
  lit += vec3(1.0, 0.99, 0.96) * (spec1 + spec2) + vec3(0.84, 0.92, 0.86) * fresnel;

  vec3 finalRgb = mix(lit, base.rgb + vec3(spec1 * 0.22 + fresnel * 0.20), clamp(uEmissive, 0.0, 1.0));
  fragColor = vec4(finalRgb, base.a);
}
`;

export type HandheldButton = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT' | 'A' | 'B' | 'START' | 'SELECT';

const KEY_INPUTS: Record<string, HandheldButton> = {
  ArrowUp: 'UP', ArrowDown: 'DOWN', ArrowLeft: 'LEFT', ArrowRight: 'RIGHT',
  KeyW: 'UP', KeyS: 'DOWN', KeyA: 'LEFT', KeyD: 'RIGHT',
  KeyZ: 'A', KeyJ: 'A', Space: 'A',
  KeyX: 'B', KeyK: 'B', ShiftLeft: 'B',
  Enter: 'START', Backspace: 'SELECT',
};

const BUTTON_TO_KEY: Record<HandheldButton, {key: string; code: string}> = {
  UP: {key: 'ArrowUp', code: 'ArrowUp'},
  DOWN: {key: 'ArrowDown', code: 'ArrowDown'},
  LEFT: {key: 'ArrowLeft', code: 'ArrowLeft'},
  RIGHT: {key: 'ArrowRight', code: 'ArrowRight'},
  A: {key: 'z', code: 'KeyZ'},
  B: {key: 'x', code: 'KeyX'},
  START: {key: 'Enter', code: 'Enter'},
  SELECT: {key: 'Backspace', code: 'Backspace'},
};

const DPAD_BUTTONS = new Set<HandheldButton>(['UP', 'DOWN', 'LEFT', 'RIGHT']);

function dispatchHandheldKey(btn: HandheldButton, type: 'keydown' | 'keyup') {
  const {key, code} = BUTTON_TO_KEY[btn];
  window.dispatchEvent(new KeyboardEvent(type, {key, code, bubbles: true}));
}

interface GpuMesh {
  vao: WebGLVertexArrayObject;
  count: number;
  dispose: () => void;
}

interface DeviceLayout3D {
  readonly defaultDistance: number;
  readonly frontPlaneZ: number;
  readonly dpad: readonly [number, number];
  readonly btnA: readonly [number, number];
  readonly btnB: readonly [number, number];
  readonly btnSelect: readonly [number, number];
  readonly btnStart: readonly [number, number];
  readonly sysTilt: number;
  readonly dpadRadius: number;
  readonly faceBtnRadius: number;
  readonly name: string;
}

const DEVICE_LAYOUTS: Record<Slopboy3DDeviceProfile, DeviceLayout3D> = {
  'slopboy-1000': {
    defaultDistance: 5.15,
    frontPlaneZ: 0.25,
    dpad: [-0.48, -0.58],
    btnA: [0.67, -0.50],
    btnB: [0.31, -0.64],
    btnSelect: [-0.27, -1.16],
    btnStart: [0.09, -1.16],
    sysTilt: 0.34,
    dpadRadius: 0.285,
    faceBtnRadius: 0.175,
    name: 'Slopboy 1000',
  },
  'slopboy-pocket': {
    defaultDistance: 4.65,
    frontPlaneZ: 0.24,
    dpad: [-0.46, -0.52],
    btnA: [0.62, -0.44],
    btnB: [0.28, -0.58],
    btnSelect: [-0.26, -0.98],
    btnStart: [0.10, -0.98],
    sysTilt: 0.34,
    dpadRadius: 0.275,
    faceBtnRadius: 0.165,
    name: 'Slopboy Pocket',
  },
  'slopboy-wide': {
    defaultDistance: 5.85,
    frontPlaneZ: 0.24,
    dpad: [-1.36, 0.10],
    btnA: [1.50, 0.16],
    btnB: [1.18, -0.02],
    btnSelect: [-1.46, -0.52],
    btnStart: [-1.14, -0.52],
    sysTilt: 0.22,
    dpadRadius: 0.28,
    faceBtnRadius: 0.165,
    name: 'Slopboy 2000 Wide',
  },
  'slopboy-fold': {
    defaultDistance: 5.75,
    frontPlaneZ: 0.18,
    dpad: [-0.54, -0.78],
    btnA: [0.68, -0.72],
    btnB: [0.34, -0.84],
    btnSelect: [-0.24, -1.44],
    btnStart: [0.24, -1.44],
    sysTilt: 0.0,
    dpadRadius: 0.28,
    faceBtnRadius: 0.165,
    name: 'Slopboy Fold SP',
  },
};

function hexToRgb(hex: string, fallback: [number, number, number]): [number, number, number] {
  const clean = hex.trim().replace('#', '');
  if (clean.length === 6) {
    const n = parseInt(clean, 16);
    if (Number.isFinite(n)) return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }
  return fallback;
}

function compileProgram(gl: WebGL2RenderingContext): WebGLProgram | null {
  const vs = gl.createShader(gl.VERTEX_SHADER);
  const fs = gl.createShader(gl.FRAGMENT_SHADER);
  if (!vs || !fs) return null;
  gl.shaderSource(vs, VERT_SRC);
  gl.compileShader(vs);
  gl.shaderSource(fs, FRAG_SRC);
  gl.compileShader(fs);
  const prog = gl.createProgram();
  if (!prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

function uploadMesh(gl: WebGL2RenderingContext, data: MeshData): GpuMesh {
  const vao = gl.createVertexArray()!;
  gl.bindVertexArray(vao);

  const posBuf = gl.createBuffer()!;
  gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
  gl.bufferData(gl.ARRAY_BUFFER, data.positions, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

  const normBuf = gl.createBuffer()!;
  gl.bindBuffer(gl.ARRAY_BUFFER, normBuf);
  gl.bufferData(gl.ARRAY_BUFFER, data.normals, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

  const uvBuf = gl.createBuffer()!;
  gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
  gl.bufferData(gl.ARRAY_BUFFER, data.uvs, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);

  const idxBuf = gl.createBuffer()!;
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data.indices, gl.STATIC_DRAW);

  gl.bindVertexArray(null);
  return {
    vao,
    count: data.indices.length,
    dispose: () => {
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(posBuf);
      gl.deleteBuffer(normBuf);
      gl.deleteBuffer(uvBuf);
      gl.deleteBuffer(idxBuf);
    },
  };
}

function createTextureFromCanvas(
  gl: WebGL2RenderingContext,
  source: HTMLCanvasElement,
  pixelated = false,
): WebGLTexture {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, pixelated ? gl.NEAREST : gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, pixelated ? gl.NEAREST : gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  return tex;
}

/** Raycasts screen coordinates onto the active handheld's local front button plane. */
function pickHandheldButton(
  clientX: number,
  clientY: number,
  rect: DOMRect,
  yaw: number,
  pitch: number,
  distance: number,
  layout: DeviceLayout3D,
): HandheldButton | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
  const ndcY = 1 - ((clientY - rect.top) / rect.height) * 2;
  const aspect = rect.width / rect.height;
  const tanHalfFov = Math.tan((38 * Math.PI) / 360);

  const dxW = ndcX * aspect * tanHalfFov;
  const dyW = ndcY * tanHalfFov;
  const dzW = -1;

  // Inverse of root = Rx(pitch) * Ry(yaw) is Ry(-yaw) * Rx(-pitch)
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const toLocal = (x: number, y: number, z: number): [number, number, number] => {
    const y1 = cp * y + sp * z;
    const z1 = -sp * y + cp * z;
    return [cy * x - sy * z1, y1, sy * x + cy * z1];
  };

  const [ox, oy, oz] = toLocal(0, 0, distance);
  const [dx, dy, dz] = toLocal(dxW, dyW, dzW);

  const buttonPlaneZ = layout.frontPlaneZ;
  if (oz <= buttonPlaneZ || dz >= -0.05) return null;
  const t = (buttonPlaneZ - oz) / dz;
  if (t <= 0) return null;

  const lx = ox + dx * t;
  const ly = oy + dy * t;

  if (Math.hypot(lx - layout.btnA[0], ly - layout.btnA[1]) <= layout.faceBtnRadius) return 'A';
  if (Math.hypot(lx - layout.btnB[0], ly - layout.btnB[1]) <= layout.faceBtnRadius) return 'B';

  const dpx = lx - layout.dpad[0];
  const dpy = ly - layout.dpad[1];
  if (
    Math.abs(dpx) <= layout.dpadRadius &&
    Math.abs(dpy) <= layout.dpadRadius &&
    Math.hypot(dpx, dpy) >= 0.05
  ) {
    if (Math.abs(dpx) > Math.abs(dpy)) return dpx > 0 ? 'RIGHT' : 'LEFT';
    return dpy > 0 ? 'UP' : 'DOWN';
  }

  const cs = Math.cos(-layout.sysTilt), ss = Math.sin(-layout.sysTilt);
  const testSys = (cx: number, cyPos: number) => {
    const rx = lx - cx;
    const ry = ly - cyPos;
    const ux = cs * rx - ss * ry;
    const uy = ss * rx + cs * ry;
    return Math.abs(ux) <= 0.145 && Math.abs(uy) <= 0.085;
  };
  if (testSys(layout.btnSelect[0], layout.btnSelect[1])) return 'SELECT';
  if (testSys(layout.btnStart[0], layout.btnStart[1])) return 'START';

  return null;
}

export interface Slopboy3DStageProps {
  stageEl: HTMLElement;
  deviceProfile?: Slopboy3DDeviceProfile;
  gameTitle?: string;
  screenCanvasSelector?: string;
  onButtonInput?: (btn: HandheldButton, pressed: boolean) => void;
}

export default function Slopboy3DStage({
  stageEl,
  deviceProfile = 'slopboy-1000',
  gameTitle: gameTitleProp,
  screenCanvasSelector,
  onButtonInput,
}: Slopboy3DStageProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [webglError, setWebglError] = useState(false);
  const [hoverBtn, setHoverBtn] = useState(false);
  const [hingeDeg, setHingeDeg] = useState(18);
  const hingeRef = useRef(18);

  const layout = DEVICE_LAYOUTS[deviceProfile] ?? DEVICE_LAYOUTS['slopboy-1000'];
  const onButtonInputRef = useRef(onButtonInput);

  useEffect(() => {
    onButtonInputRef.current = onButtonInput;
  }, [onButtonInput]);

  useEffect(() => {
    hingeRef.current = hingeDeg;
  }, [hingeDeg]);

  // Orbit state stored in refs for zero-re-render 60fps animation
  const orbitRef = useRef({
    yaw: 0.16,
    pitch: 0.05,
    distance: layout.defaultDistance,
    targetYaw: 0.16,
    targetPitch: 0.05,
    targetDistance: layout.defaultDistance,
    draggingPointerId: null as number | null,
    lastX: 0,
    lastY: 0,
  });

  useEffect(() => {
    orbitRef.current.targetDistance = layout.defaultDistance;
  }, [layout.defaultDistance]);

  const pressedRef = useRef(new Set<HandheldButton>());
  const pointerButtonsRef = useRef(new Map<number, HandheldButton>());

  const emitButton = (btn: HandheldButton, down: boolean) => {
    if (onButtonInputRef.current) {
      onButtonInputRef.current(btn, down);
    } else {
      dispatchHandheldKey(btn, down ? 'keydown' : 'keyup');
    }
  };

  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      const btn = KEY_INPUTS[e.code];
      if (btn) pressedRef.current.add(btn);
    };
    const onUp = (e: KeyboardEvent) => {
      const btn = KEY_INPUTS[e.code];
      if (btn) pressedRef.current.delete(btn);
    };
    const releaseAllPointers = () => {
      pointerButtonsRef.current.forEach(btn => {
        if (onButtonInputRef.current) onButtonInputRef.current(btn, false);
        else dispatchHandheldKey(btn, 'keyup');
      });
      pointerButtonsRef.current.clear();
      pressedRef.current.clear();
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', releaseAllPointers);
    return () => {
      releaseAllPointers();
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', releaseAllPointers);
    };
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const gl = canvas.getContext('webgl2', {
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      queueMicrotask(() => setWebglError(true));
      return;
    }

    const program = compileProgram(gl);
    if (!program) {
      queueMicrotask(() => setWebglError(true));
      return;
    }

    // Build generation-specific procedural 3D meshes
    const buildMeshes = () => {
      const common = {
        dpadV: uploadMesh(gl, createRoundedBox(0.16, 0.49, 0.074, 0.028, 0.009, 4)),
        dpadH: uploadMesh(gl, createRoundedBox(0.49, 0.16, 0.074, 0.028, 0.009, 4)),
        dpadDecal: uploadMesh(gl, createQuad(0.48, 0.48)),
        faceBtn: uploadMesh(gl, createBeveledCylinder(0.142, 0.082, 0.016, 32)),
        faceBtnCap: uploadMesh(gl, createQuad(0.236, 0.236)),
        sysBtn: uploadMesh(gl, createRoundedBox(0.22, 0.078, 0.052, 0.038, 0.01, 5)),
        ledRing: uploadMesh(gl, createBeveledCylinder(0.042, 0.022, 0.006, 24)),
        ledCore: uploadMesh(gl, createBeveledCylinder(0.029, 0.028, 0.008, 24)),
      };

      if (deviceProfile === 'slopboy-pocket') {
        return {
          ...common,
          chassis: uploadMesh(gl, createRoundedBox(1.94, 2.66, 0.40, 0.17, 0.022, 7)),
          bezel: uploadMesh(gl, createRoundedBox(1.56, 1.38, 0.044, 0.09, 0.011, 6)),
          bezelDecal: uploadMesh(gl, createQuad(1.54, 1.36)),
          screenWell: uploadMesh(gl, createRoundedBox(1.16, 1.16, 0.018, 0.04, 0.006, 5)),
          screenQuad: uploadMesh(gl, createQuad(1.08, 1.08)),
          frontDecal: uploadMesh(gl, createQuad(1.88, 2.60)),
          backDecal: uploadMesh(gl, createQuad(1.88, 2.60, true)),
          cartridge: uploadMesh(gl, createRoundedBox(1.12, 0.96, 0.13, 0.05, 0.014, 5)),
          cartLabel: uploadMesh(gl, createQuad(1.0, 0.86, true)),
          shoulder: null as GpuMesh | null,
          hingeBarrel: null as GpuMesh | null,
          lidChassis: null as GpuMesh | null,
          lidOuterDecal: null as GpuMesh | null,
        };
      }

      if (deviceProfile === 'slopboy-wide') {
        return {
          ...common,
          chassis: uploadMesh(gl, createRoundedBox(3.64, 1.88, 0.40, 0.22, 0.024, 7)),
          bezel: uploadMesh(gl, createRoundedBox(1.96, 1.36, 0.044, 0.085, 0.011, 6)),
          bezelDecal: uploadMesh(gl, createQuad(1.94, 1.34)),
          screenWell: uploadMesh(gl, createRoundedBox(1.66, 1.12, 0.018, 0.04, 0.006, 5)),
          screenQuad: uploadMesh(gl, createQuad(1.56, 1.04)),
          frontDecal: uploadMesh(gl, createQuad(3.58, 1.82)),
          backDecal: uploadMesh(gl, createQuad(3.58, 1.82, true)),
          cartridge: uploadMesh(gl, createRoundedBox(1.16, 0.84, 0.13, 0.05, 0.014, 5)),
          cartLabel: uploadMesh(gl, createQuad(1.04, 0.74, true)),
          shoulder: uploadMesh(gl, createRoundedBox(0.76, 0.16, 0.24, 0.06, 0.012, 5)),
          hingeBarrel: null as GpuMesh | null,
          lidChassis: null as GpuMesh | null,
          lidOuterDecal: null as GpuMesh | null,
        };
      }

      if (deviceProfile === 'slopboy-fold') {
        return {
          ...common,
          chassis: uploadMesh(gl, createRoundedBox(2.14, 1.86, 0.28, 0.14, 0.020, 6)),
          bezel: uploadMesh(gl, createRoundedBox(1.86, 1.44, 0.036, 0.08, 0.010, 6)),
          bezelDecal: uploadMesh(gl, createQuad(1.84, 1.42)),
          screenWell: uploadMesh(gl, createRoundedBox(1.56, 1.18, 0.016, 0.035, 0.005, 5)),
          screenQuad: uploadMesh(gl, createQuad(1.48, 1.11)),
          frontDecal: uploadMesh(gl, createQuad(2.08, 1.80)),
          backDecal: uploadMesh(gl, createQuad(2.08, 1.80, true)),
          cartridge: uploadMesh(gl, createRoundedBox(1.12, 0.74, 0.11, 0.045, 0.012, 5)),
          cartLabel: uploadMesh(gl, createQuad(1.0, 0.64, true)),
          shoulder: null as GpuMesh | null,
          hingeBarrel: uploadMesh(gl, createBeveledCylinder(0.11, 2.04, 0.02, 24)),
          lidChassis: uploadMesh(gl, createRoundedBox(2.14, 1.72, 0.18, 0.14, 0.018, 6)),
          lidOuterDecal: uploadMesh(gl, createQuad(2.06, 1.66, true)),
        };
      }

      // Default: Slopboy 1000 (unchanged flagship geometry)
      return {
        ...common,
        chassis: uploadMesh(gl, createRoundedBox(2.0, 3.22, 0.42, 0.175, 0.022, 7)),
        bezel: uploadMesh(gl, createRoundedBox(1.66, 1.52, 0.044, 0.095, 0.011, 6)),
        bezelDecal: uploadMesh(gl, createQuad(1.64, 1.50)),
        screenWell: uploadMesh(gl, createRoundedBox(1.38, 1.24, 0.018, 0.045, 0.006, 5)),
        screenQuad: uploadMesh(gl, createQuad(1.30, 1.17)),
        frontDecal: uploadMesh(gl, createQuad(1.94, 3.16)),
        backDecal: uploadMesh(gl, createQuad(1.94, 3.16, true)),
        cartridge: uploadMesh(gl, createRoundedBox(1.16, 1.12, 0.14, 0.055, 0.014, 5)),
        cartLabel: uploadMesh(gl, createQuad(1.04, 1.0, true)),
        shoulder: null as GpuMesh | null,
        hingeBarrel: null as GpuMesh | null,
        lidChassis: null as GpuMesh | null,
        lidOuterDecal: null as GpuMesh | null,
      };
    };

    const meshes = buildMeshes();

    const readShellColors = (): ShellPalette => {
      const cs = getComputedStyle(stageEl);
      const pick = (a: string, b: string, fallback: string) =>
        cs.getPropertyValue(a).trim() || cs.getPropertyValue(b).trim() || fallback;
      return {
        shell: pick('--v2-shell', '--kh-shell', '#d9d1bc'),
        shadow: pick('--v2-shadow', '--kh-shadow', '#9eaa9c'),
        ink: pick('--v2-ink', '--kh-ink', '#283b3e'),
        face: pick('--v2-face', '--kh-btn', '#c36b5d'),
      };
    };

    const titleEl = document.querySelector('.v2-session-id strong, .kh-session-id h1');
    const gameTitle = gameTitleProp?.trim() || titleEl?.textContent?.trim() || 'SLOPBOY';

    let currentColors = readShellColors();
    let themeDirty = false;
    let frontDecalTex = createTextureFromCanvas(
      gl,
      renderFrontDecal(currentColors, gameTitle, deviceProfile),
      false,
    );
    let backDecalTex = createTextureFromCanvas(
      gl,
      renderBackDecal(currentColors, deviceProfile),
      false,
    );
    let lidOuterTex =
      deviceProfile === 'slopboy-fold'
        ? createTextureFromCanvas(gl, renderFoldLidOuterDecal(currentColors), false)
        : null;
    const bezelDecalTex = createTextureFromCanvas(gl, renderBezelDecal(deviceProfile), false);
    const dpadDecalTex = createTextureFromCanvas(gl, renderDpadDecal(), false);
    const btnATex = createTextureFromCanvas(gl, renderFaceButtonCap('A'), false);
    const btnBTex = createTextureFromCanvas(gl, renderFaceButtonCap('B'), false);
    const cartLabelTex = createTextureFromCanvas(
      gl,
      renderCartridgeLabel(gameTitle, '#5b7f6e', deviceProfile),
      false,
    );

    const themeObserver = new MutationObserver(() => {
      themeDirty = true;
    });
    themeObserver.observe(stageEl, {attributes: true, attributeFilter: ['style', 'class']});

    const screenTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, screenTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

    const loc = {
      proj: gl.getUniformLocation(program, 'uProjection'),
      view: gl.getUniformLocation(program, 'uView'),
      model: gl.getUniformLocation(program, 'uModel'),
      cam: gl.getUniformLocation(program, 'uCameraPos'),
      color: gl.getUniformLocation(program, 'uColor'),
      shadowTint: gl.getUniformLocation(program, 'uShadowTint'),
      rough: gl.getUniformLocation(program, 'uRoughness'),
      emissive: gl.getUniformLocation(program, 'uEmissive'),
      useTex: gl.getUniformLocation(program, 'uUseTexture'),
      tex: gl.getUniformLocation(program, 'uTexture'),
    };

    const syncSize = () => {
      const cssW = container.clientWidth;
      const cssH = container.clientHeight;
      if (cssW < 10 || cssH < 10) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.min(4096, Math.round(cssW * dpr));
      const h = Math.min(4096, Math.round(cssH * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };
    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(container);

    let raf = 0;
    const defaultHemiBottom: [number, number, number] = [0.24, 0.27, 0.27];

    const drawPart = (
      mesh: GpuMesh,
      model: Mat4,
      color: [number, number, number, number],
      roughness: number,
      emissive = 0,
      texture: WebGLTexture | null = null,
      shadowTint: [number, number, number] = defaultHemiBottom,
    ) => {
      gl.uniformMatrix4fv(loc.model, false, model);
      gl.uniform4f(loc.color, color[0], color[1], color[2], color[3]);
      gl.uniform3f(loc.shadowTint, shadowTint[0], shadowTint[1], shadowTint[2]);
      gl.uniform1f(loc.rough, roughness);
      gl.uniform1f(loc.emissive, emissive);
      if (texture) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.uniform1i(loc.tex, 0);
        gl.uniform1i(loc.useTex, 1);
      } else {
        gl.uniform1i(loc.useTex, 0);
      }
      gl.bindVertexArray(mesh.vao);
      gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
    };

    const render = () => {
      raf = requestAnimationFrame(render);

      if (themeDirty) {
        themeDirty = false;
        const next = readShellColors();
        if (
          next.shell !== currentColors.shell ||
          next.shadow !== currentColors.shadow ||
          next.ink !== currentColors.ink ||
          next.face !== currentColors.face
        ) {
          currentColors = next;
          gl.deleteTexture(frontDecalTex);
          gl.deleteTexture(backDecalTex);
          frontDecalTex = createTextureFromCanvas(
            gl,
            renderFrontDecal(currentColors, gameTitle, deviceProfile),
            false,
          );
          backDecalTex = createTextureFromCanvas(
            gl,
            renderBackDecal(currentColors, deviceProfile),
            false,
          );
          if (lidOuterTex) {
            gl.deleteTexture(lidOuterTex);
            lidOuterTex = createTextureFromCanvas(gl, renderFoldLidOuterDecal(currentColors), false);
          }
        }
      }

      const o = orbitRef.current;
      o.yaw += (o.targetYaw - o.yaw) * 0.14;
      o.pitch += (o.targetPitch - o.pitch) * 0.14;
      o.distance += (o.targetDistance - o.distance) * 0.14;

      // Upload live game canvas frame
      let sourceCanvas: HTMLCanvasElement | null = null;
      let useFx = false;
      if (screenCanvasSelector) {
        sourceCanvas = stageEl.querySelector<HTMLCanvasElement>(screenCanvasSelector);
      } else {
        const fxCanvas = stageEl.querySelector<HTMLCanvasElement>('.v2-fx-output');
        const rawCanvas = stageEl.querySelector<HTMLCanvasElement>('.v2-raw-frame');
        useFx = Boolean(
          fxCanvas &&
            parseFloat(getComputedStyle(fxCanvas).opacity || '0') > 0.5 &&
            fxCanvas.width > 0,
        );
        sourceCanvas = useFx ? fxCanvas : rawCanvas;
      }

      if (sourceCanvas && sourceCanvas.width > 0 && sourceCanvas.height > 0) {
        gl.bindTexture(gl.TEXTURE_2D, screenTex);
        const filter = useFx ? gl.LINEAR : gl.NEAREST;
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);
      }

      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(program);

      const aspect = canvas.width / Math.max(1, canvas.height);
      const proj = mat4Perspective((38 * Math.PI) / 180, aspect, 0.1, 30);
      const camPos: [number, number, number] = [0, 0, o.distance];
      const view = mat4LookAt(camPos, [0, 0, 0]);
      gl.uniformMatrix4fv(loc.proj, false, proj);
      gl.uniformMatrix4fv(loc.view, false, view);
      gl.uniform3f(loc.cam, camPos[0], camPos[1], camPos[2]);

      const root = mat4Multiply(mat4RotateX(o.pitch), mat4RotateY(o.yaw));
      const shellRgb = hexToRgb(currentColors.shell, [0.85, 0.82, 0.74]);
      const shadowRgb = hexToRgb(currentColors.shadow, [0.62, 0.67, 0.61]);
      const faceRgb = hexToRgb(currentColors.face, [0.76, 0.42, 0.36]);
      const isDarkShell = shellLuminance(currentColors.shell) < 0.22;
      const shellRoughness = isDarkShell ? 0.46 : 0.68;
      const chassisShadowTint: [number, number, number] = [
        shadowRgb[0] * 0.42,
        shadowRgb[1] * 0.42,
        shadowRgb[2] * 0.42,
      ];
      const keys = pressedRef.current;

      const tiltX = (keys.has('DOWN') ? 0.15 : 0) - (keys.has('UP') ? 0.15 : 0);
      const tiltY = (keys.has('RIGHT') ? 0.15 : 0) - (keys.has('LEFT') ? 0.15 : 0);
      const bPress = keys.has('B') ? -0.028 : 0;
      const aPress = keys.has('A') ? -0.028 : 0;
      const selPress = keys.has('SELECT') ? -0.02 : 0;
      const startPress = keys.has('START') ? -0.02 : 0;

      const drawControls = (zBase: number) => {
        const dpadModel = mat4Multiply(
          mat4Multiply(root, mat4Translate(layout.dpad[0], layout.dpad[1], zBase)),
          mat4Multiply(mat4RotateX(tiltX), mat4RotateY(tiltY)),
        );
        drawPart(meshes.dpadV, dpadModel, [0.16, 0.23, 0.25, 1], 0.38);
        drawPart(meshes.dpadH, dpadModel, [0.16, 0.23, 0.25, 1], 0.38);
        drawPart(
          meshes.dpadDecal,
          mat4Multiply(dpadModel, mat4Translate(0, 0, 0.0385)),
          [1, 1, 1, 1],
          0.4,
          0.15,
          dpadDecalTex,
        );

        const bModel = mat4Multiply(root, mat4Translate(layout.btnB[0], layout.btnB[1], zBase + 0.002 + bPress));
        const aModel = mat4Multiply(root, mat4Translate(layout.btnA[0], layout.btnA[1], zBase + 0.002 + aPress));
        drawPart(meshes.faceBtn, bModel, [...faceRgb, 1], 0.28);
        drawPart(meshes.faceBtnCap, mat4Multiply(bModel, mat4Translate(0, 0, 0.0425)), [1, 1, 1, 1], 0.3, 0.18, btnBTex);
        drawPart(meshes.faceBtn, aModel, [...faceRgb, 1], 0.28);
        drawPart(meshes.faceBtnCap, mat4Multiply(aModel, mat4Translate(0, 0, 0.0425)), [1, 1, 1, 1], 0.3, 0.18, btnATex);

        const selModel = mat4Multiply(
          mat4Multiply(root, mat4Translate(layout.btnSelect[0], layout.btnSelect[1], zBase - 0.002 + selPress)),
          mat4RotateZ(layout.sysTilt),
        );
        const startModel = mat4Multiply(
          mat4Multiply(root, mat4Translate(layout.btnStart[0], layout.btnStart[1], zBase - 0.002 + startPress)),
          mat4RotateZ(layout.sysTilt),
        );
        drawPart(meshes.sysBtn, selModel, [0.34, 0.41, 0.43, 1], 0.46);
        drawPart(meshes.sysBtn, startModel, [0.34, 0.41, 0.43, 1], 0.46);
      };

      if (deviceProfile === 'slopboy-fold' && meshes.hingeBarrel && meshes.lidChassis && meshes.lidOuterDecal) {
        // Lower control deck centered at y = -0.84
        const baseRoot = mat4Multiply(root, mat4Translate(0, -0.84, 0));
        drawPart(meshes.chassis, baseRoot, [...shellRgb, 1], shellRoughness, 0, null, chassisShadowTint);
        drawPart(meshes.frontDecal, mat4Multiply(baseRoot, mat4Translate(0, 0, 0.142)), [1, 1, 1, 1], shellRoughness, 0, frontDecalTex);
        drawPart(meshes.backDecal, mat4Multiply(baseRoot, mat4Translate(0, 0, -0.142)), [1, 1, 1, 1], shellRoughness, 0, backDecalTex);

        // Rear cartridge in lower base
        drawPart(meshes.cartridge, mat4Multiply(root, mat4Translate(0, -0.50, -0.135)), [0.21, 0.28, 0.30, 1], 0.48);
        drawPart(meshes.cartLabel, mat4Multiply(root, mat4Translate(0, -0.50, -0.193)), [1, 1, 1, 1], 0.32, 0.1, cartLabelTex);

        // Interactive controls on lower deck
        drawControls(0.154);

        // Cylindrical 3D hinge barrel along X at y = 0.10, z = 0.02
        const hingeMat = mat4Multiply(
          mat4Multiply(root, mat4Translate(0, 0.10, 0.02)),
          mat4RotateY(Math.PI / 2),
        );
        drawPart(meshes.hingeBarrel, hingeMat, [...shadowRgb, 1], 0.42, 0, null, chassisShadowTint);

        // Hinged upper screen lid rotating around (0, 0.10, 0.02)
        const lidRad = (hingeRef.current * Math.PI) / 180;
        const lidPivot = mat4Multiply(
          mat4Multiply(root, mat4Translate(0, 0.10, 0.02)),
          mat4RotateX(lidRad),
        );
        const lidCenter = mat4Multiply(lidPivot, mat4Translate(0, 0.90, 0));
        drawPart(meshes.lidChassis, lidCenter, [...shellRgb, 1], shellRoughness, 0, null, chassisShadowTint);
        drawPart(meshes.lidOuterDecal, mat4Multiply(lidCenter, mat4Translate(0, 0, -0.093)), [1, 1, 1, 1], shellRoughness, 0, lidOuterTex);

        drawPart(meshes.bezel, mat4Multiply(lidCenter, mat4Translate(0, -0.02, 0.094)), [0.14, 0.20, 0.22, 1], 0.36);
        drawPart(meshes.bezelDecal, mat4Multiply(lidCenter, mat4Translate(0, -0.02, 0.114)), [1, 1, 1, 1], 0.36, 0.12, bezelDecalTex);
        drawPart(meshes.screenWell, mat4Multiply(lidCenter, mat4Translate(0, -0.02, 0.113)), [0.05, 0.09, 0.10, 1], 0.42);
        drawPart(meshes.screenQuad, mat4Multiply(lidCenter, mat4Translate(0, -0.02, 0.123)), [1, 1, 1, 1], 0.14, 0.86, screenTex);

        // Lid power LED
        drawPart(meshes.ledRing, mat4Multiply(lidCenter, mat4Translate(0.84, 0.72, 0.092)), [0.16, 0.25, 0.18, 1], 0.4);
        drawPart(meshes.ledCore, mat4Multiply(lidCenter, mat4Translate(0.84, 0.72, 0.095)), [0.68, 0.94, 0.34, 1], 0.18, 0.88);
        return;
      }

      if (deviceProfile === 'slopboy-wide') {
        drawPart(meshes.chassis, root, [...shellRgb, 1], shellRoughness, 0, null, chassisShadowTint);
        if (meshes.shoulder) {
          drawPart(meshes.shoulder, mat4Multiply(root, mat4Translate(-1.24, 0.94, -0.02)), [...shadowRgb, 1], 0.42);
          drawPart(meshes.shoulder, mat4Multiply(root, mat4Translate(1.24, 0.94, -0.02)), [...shadowRgb, 1], 0.42);
        }
        drawPart(meshes.frontDecal, mat4Multiply(root, mat4Translate(0, 0, 0.202)), [1, 1, 1, 1], shellRoughness, 0, frontDecalTex);
        drawPart(meshes.backDecal, mat4Multiply(root, mat4Translate(0, 0, -0.202)), [1, 1, 1, 1], shellRoughness, 0, backDecalTex);

        drawPart(meshes.bezel, mat4Multiply(root, mat4Translate(0, -0.04, 0.204)), [0.14, 0.20, 0.22, 1], 0.36);
        drawPart(meshes.bezelDecal, mat4Multiply(root, mat4Translate(0, -0.04, 0.227)), [1, 1, 1, 1], 0.36, 0.12, bezelDecalTex);
        drawPart(meshes.screenWell, mat4Multiply(root, mat4Translate(0, -0.04, 0.226)), [0.05, 0.09, 0.10, 1], 0.42);
        drawPart(meshes.screenQuad, mat4Multiply(root, mat4Translate(0, -0.04, 0.237)), [1, 1, 1, 1], 0.14, 0.86, screenTex);

        drawPart(meshes.ledRing, mat4Multiply(root, mat4Translate(0.84, 0.72, 0.202)), [0.16, 0.25, 0.18, 1], 0.4);
        drawPart(meshes.ledCore, mat4Multiply(root, mat4Translate(0.84, 0.72, 0.205)), [0.68, 0.94, 0.34, 1], 0.18, 0.88);

        drawControls(0.214);

        drawPart(meshes.cartridge, mat4Multiply(root, mat4Translate(0, 0.38, -0.19)), [0.21, 0.28, 0.30, 1], 0.48);
        drawPart(meshes.cartLabel, mat4Multiply(root, mat4Translate(0, 0.38, -0.258)), [1, 1, 1, 1], 0.32, 0.1, cartLabelTex);
        return;
      }

      if (deviceProfile === 'slopboy-pocket') {
        drawPart(meshes.chassis, root, [...shellRgb, 1], shellRoughness, 0, null, chassisShadowTint);
        drawPart(meshes.frontDecal, mat4Multiply(root, mat4Translate(0, 0, 0.202)), [1, 1, 1, 1], shellRoughness, 0, frontDecalTex);
        drawPart(meshes.backDecal, mat4Multiply(root, mat4Translate(0, 0, -0.202)), [1, 1, 1, 1], shellRoughness, 0, backDecalTex);

        drawPart(meshes.bezel, mat4Multiply(root, mat4Translate(0, 0.36, 0.204)), [0.14, 0.20, 0.22, 1], 0.36);
        drawPart(meshes.bezelDecal, mat4Multiply(root, mat4Translate(0, 0.36, 0.227)), [1, 1, 1, 1], 0.36, 0.12, bezelDecalTex);
        drawPart(meshes.screenWell, mat4Multiply(root, mat4Translate(0, 0.36, 0.226)), [0.05, 0.09, 0.10, 1], 0.42);
        drawPart(meshes.screenQuad, mat4Multiply(root, mat4Translate(0, 0.36, 0.237)), [1, 1, 1, 1], 0.14, 0.86, screenTex);

        drawPart(meshes.ledRing, mat4Multiply(root, mat4Translate(0.73, 1.07, 0.202)), [0.16, 0.25, 0.18, 1], 0.4);
        drawPart(meshes.ledCore, mat4Multiply(root, mat4Translate(0.73, 1.07, 0.205)), [0.68, 0.94, 0.34, 1], 0.18, 0.88);

        drawControls(0.214);

        drawPart(meshes.cartridge, mat4Multiply(root, mat4Translate(0, 0.72, -0.19)), [0.21, 0.28, 0.30, 1], 0.48);
        drawPart(meshes.cartLabel, mat4Multiply(root, mat4Translate(0, 0.72, -0.258)), [1, 1, 1, 1], 0.32, 0.1, cartLabelTex);
        return;
      }

      // Default: Slopboy 1000
      drawPart(meshes.chassis, root, [...shellRgb, 1], shellRoughness, 0, null, chassisShadowTint);
      drawPart(meshes.frontDecal, mat4Multiply(root, mat4Translate(0, 0, 0.212)), [1, 1, 1, 1], shellRoughness, 0, frontDecalTex);
      drawPart(meshes.backDecal, mat4Multiply(root, mat4Translate(0, 0, -0.212)), [1, 1, 1, 1], shellRoughness, 0, backDecalTex);

      drawPart(meshes.bezel, mat4Multiply(root, mat4Translate(0, 0.46, 0.214)), [0.14, 0.20, 0.22, 1], 0.36);
      drawPart(meshes.bezelDecal, mat4Multiply(root, mat4Translate(0, 0.46, 0.237)), [1, 1, 1, 1], 0.36, 0.12, bezelDecalTex);
      drawPart(meshes.screenWell, mat4Multiply(root, mat4Translate(0, 0.46, 0.236)), [0.05, 0.09, 0.10, 1], 0.42);
      drawPart(meshes.screenQuad, mat4Multiply(root, mat4Translate(0, 0.46, 0.247)), [1, 1, 1, 1], 0.14, 0.86, screenTex);

      drawPart(meshes.ledRing, mat4Multiply(root, mat4Translate(0.75, 1.31, 0.212)), [0.16, 0.25, 0.18, 1], 0.4);
      drawPart(meshes.ledCore, mat4Multiply(root, mat4Translate(0.75, 1.31, 0.215)), [0.68, 0.94, 0.34, 1], 0.18, 0.88);

      drawControls(0.224);

      drawPart(meshes.cartridge, mat4Multiply(root, mat4Translate(0, 0.96, -0.20)), [0.21, 0.28, 0.30, 1], 0.48);
      drawPart(meshes.cartLabel, mat4Multiply(root, mat4Translate(0, 0.96, -0.272)), [1, 1, 1, 1], 0.32, 0.1, cartLabelTex);
    };

    raf = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      themeObserver.disconnect();
      Object.values(meshes).forEach(m => m?.dispose());
      gl.deleteTexture(frontDecalTex);
      gl.deleteTexture(backDecalTex);
      if (lidOuterTex) gl.deleteTexture(lidOuterTex);
      gl.deleteTexture(bezelDecalTex);
      gl.deleteTexture(dpadDecalTex);
      gl.deleteTexture(btnATex);
      gl.deleteTexture(btnBTex);
      gl.deleteTexture(cartLabelTex);
      gl.deleteTexture(screenTex);
      gl.deleteProgram(program);
    };
  }, [stageEl, deviceProfile, gameTitleProp, screenCanvasSelector, layout]);

  const hitTestPointer = (clientX: number, clientY: number): HandheldButton | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const o = orbitRef.current;
    return pickHandheldButton(
      clientX,
      clientY,
      canvas.getBoundingClientRect(),
      o.yaw,
      o.pitch,
      o.distance,
      layout,
    );
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const hit = hitTestPointer(e.clientX, e.clientY);
    if (hit) {
      pointerButtonsRef.current.set(e.pointerId, hit);
      pressedRef.current.add(hit);
      emitButton(hit, true);
      return;
    }
    const o = orbitRef.current;
    if (o.draggingPointerId === null) {
      o.draggingPointerId = e.pointerId;
      o.lastX = e.clientX;
      o.lastY = e.clientY;
    }
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const activeBtn = pointerButtonsRef.current.get(e.pointerId);
    if (activeBtn) {
      if (DPAD_BUTTONS.has(activeBtn)) {
        const nextHit = hitTestPointer(e.clientX, e.clientY);
        if (nextHit && DPAD_BUTTONS.has(nextHit) && nextHit !== activeBtn) {
          emitButton(activeBtn, false);
          pressedRef.current.delete(activeBtn);
          pointerButtonsRef.current.set(e.pointerId, nextHit);
          pressedRef.current.add(nextHit);
          emitButton(nextHit, true);
        }
      }
      return;
    }

    const o = orbitRef.current;
    if (o.draggingPointerId === e.pointerId) {
      const dx = e.clientX - o.lastX;
      const dy = e.clientY - o.lastY;
      o.lastX = e.clientX;
      o.lastY = e.clientY;
      o.targetYaw += dx * 0.01;
      o.targetPitch = Math.max(-1.25, Math.min(1.25, o.targetPitch + dy * 0.01));
      return;
    }

    if (e.pointerType === 'mouse') {
      const overBtn = Boolean(hitTestPointer(e.clientX, e.clientY));
      setHoverBtn(prev => (prev === overBtn ? prev : overBtn));
    }
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const activeBtn = pointerButtonsRef.current.get(e.pointerId);
    if (activeBtn) {
      pointerButtonsRef.current.delete(e.pointerId);
      const stillHeldByOtherPointer = Array.from(pointerButtonsRef.current.values()).includes(activeBtn);
      if (!stillHeldByOtherPointer) {
        pressedRef.current.delete(activeBtn);
        emitButton(activeBtn, false);
      }
      return;
    }
    if (orbitRef.current.draggingPointerId === e.pointerId) {
      orbitRef.current.draggingPointerId = null;
    }
  };

  const onDoubleClick = (e: ReactMouseEvent<HTMLCanvasElement>) => {
    if (hitTestPointer(e.clientX, e.clientY)) return;
    setPreset(0, 0, layout.defaultDistance - 0.2);
  };

  const onWheel = (e: ReactWheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const o = orbitRef.current;
    o.targetDistance = Math.max(2.9, Math.min(8.4, o.targetDistance + e.deltaY * 0.003));
  };

  const setPreset = (yaw: number, pitch: number, dist = layout.defaultDistance) => {
    orbitRef.current.targetYaw = yaw;
    orbitRef.current.targetPitch = pitch;
    orbitRef.current.targetDistance = dist;
  };
  const nudgeZoom = (delta: number) => {
    orbitRef.current.targetDistance = Math.max(2.9, Math.min(8.4, orbitRef.current.targetDistance + delta));
  };

  if (webglError) {
    return (
      <div className="v2-3d-fallback" role="status">
        <strong>3D WebGL view is unavailable in this browser.</strong>
        <span>Switch back to Console view to continue playing.</span>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="v2-3d-stage" data-testid="slopboy-3d-stage">
      <canvas
        ref={canvasRef}
        className={'v2-3d-canvas' + (hoverBtn ? ' is-hover-btn' : '')}
        aria-label={`Interactive 3D ${layout.name} handheld. Tap or click the 3D buttons to play, drag anywhere else to rotate 360 degrees, and scroll to zoom.`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={onDoubleClick}
        onWheel={onWheel}
      />
      <div className="v2-3d-hud-bar" role="group" aria-label="3D view camera controls">
        <button type="button" onClick={() => setPreset(0, 0, layout.defaultDistance - 0.25)}>Front</button>
        <button type="button" onClick={() => setPreset(Math.PI, 0.06, layout.defaultDistance)}>Back</button>
        <button type="button" onClick={() => setPreset(0.45, 0.14, layout.defaultDistance - 0.1)}>3/4</button>
        <span className="v2-3d-sep" aria-hidden="true" />
        <button type="button" aria-label="Zoom in 3D handheld" onClick={() => nudgeZoom(-0.55)}>+</button>
        <button type="button" aria-label="Zoom out 3D handheld" onClick={() => nudgeZoom(0.55)}>−</button>
        {deviceProfile === 'slopboy-fold' && (
          <>
            <span className="v2-3d-sep" aria-hidden="true" />
            <label className="v2-3d-hinge-control">
              <span>Hinge</span>
              <input
                type="range"
                min={0}
                max={48}
                value={hingeDeg}
                aria-label="Fold SP clamshell hinge angle"
                onChange={e => setHingeDeg(Number(e.target.value))}
              />
            </label>
          </>
        )}
      </div>
    </div>
  );
}
