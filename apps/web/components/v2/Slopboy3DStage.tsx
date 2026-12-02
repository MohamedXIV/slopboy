'use client';

import {useEffect,useRef,useState,type MouseEvent as ReactMouseEvent,type PointerEvent as ReactPointerEvent,type WheelEvent as ReactWheelEvent} from 'react';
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
  renderFrontDecal,
  shellLuminance,
  type ShellPalette,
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

type HandheldButton = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT' | 'A' | 'B' | 'START' | 'SELECT';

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

function createTextureFromCanvas(gl: WebGL2RenderingContext, source: HTMLCanvasElement, pixelated = false): WebGLTexture {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, pixelated ? gl.NEAREST : gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, pixelated ? gl.NEAREST : gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  return tex;
}

/** Raycasts screen coordinates onto the handheld's local front button plane (z = 0.25). */
function pickHandheldButton(
  clientX: number,
  clientY: number,
  rect: DOMRect,
  yaw: number,
  pitch: number,
  distance: number
): HandheldButton | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
  const ndcY = 1 - ((clientY - rect.top) / rect.height) * 2;
  const aspect = rect.width / rect.height;
  const tanHalfFov = Math.tan((38 * Math.PI) / 360);

  // World-space ray from camera (0, 0, distance)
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

  // Ignore clicks from behind the handheld or grazing angles
  const buttonPlaneZ = 0.25;
  if (oz <= buttonPlaneZ || dz >= -0.05) return null;
  const t = (buttonPlaneZ - oz) / dz;
  if (t <= 0) return null;

  const lx = ox + dx * t;
  const ly = oy + dy * t;

  // A button at (0.67, -0.50)
  if (Math.hypot(lx - 0.67, ly + 0.50) <= 0.175) return 'A';
  // B button at (0.31, -0.64)
  if (Math.hypot(lx - 0.31, ly + 0.64) <= 0.175) return 'B';

  // D-Pad centered at (-0.48, -0.58)
  const dpx = lx + 0.48;
  const dpy = ly + 0.58;
  if (Math.abs(dpx) <= 0.285 && Math.abs(dpy) <= 0.285 && Math.hypot(dpx, dpy) >= 0.05) {
    if (Math.abs(dpx) > Math.abs(dpy)) return dpx > 0 ? 'RIGHT' : 'LEFT';
    return dpy > 0 ? 'UP' : 'DOWN';
  }

  // SELECT (-0.27, -1.16) & START (0.09, -1.16), tilted +0.34 rad
  const cs = Math.cos(-0.34), ss = Math.sin(-0.34);
  const testSys = (cx: number, cyPos: number) => {
    const rx = lx - cx;
    const ry = ly - cyPos;
    const ux = cs * rx - ss * ry;
    const uy = ss * rx + cs * ry;
    return Math.abs(ux) <= 0.145 && Math.abs(uy) <= 0.085;
  };
  if (testSys(-0.27, -1.16)) return 'SELECT';
  if (testSys(0.09, -1.16)) return 'START';

  return null;
}

export default function Slopboy3DStage({stageEl}: {stageEl: HTMLElement}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [webglError, setWebglError] = useState(false);
  const [hoverBtn, setHoverBtn] = useState(false);

  // Orbit state stored in refs for zero-re-render 60fps animation
  const orbitRef = useRef({
    yaw: 0.16,
    pitch: 0.05,
    distance: 5.15,
    targetYaw: 0.16,
    targetPitch: 0.05,
    targetDistance: 5.15,
    draggingPointerId: null as number | null,
    lastX: 0,
    lastY: 0,
  });
  const pressedRef = useRef(new Set<HandheldButton>());
  const pointerButtonsRef = useRef(new Map<number, HandheldButton>());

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
        dispatchHandheldKey(btn, 'keyup');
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
    const gl = canvas.getContext('webgl2', {antialias: true, alpha: true, powerPreference: 'high-performance'});
    if (!gl) {
      setWebglError(true);
      return;
    }

    const program = compileProgram(gl);
    if (!program) {
      setWebglError(true);
      return;
    }

    // Crisp, 2D-faithful procedural 3D meshes for Slopboy 1000
    const meshes = {
      chassis: uploadMesh(gl, createRoundedBox(2.0, 3.22, 0.42, 0.175, 0.022, 7)),
      bezel: uploadMesh(gl, createRoundedBox(1.66, 1.52, 0.044, 0.095, 0.011, 6)),
      bezelDecal: uploadMesh(gl, createQuad(1.64, 1.50)),
      screenWell: uploadMesh(gl, createRoundedBox(1.38, 1.24, 0.018, 0.045, 0.006, 5)),
      screenQuad: uploadMesh(gl, createQuad(1.30, 1.17)),
      frontDecal: uploadMesh(gl, createQuad(1.94, 3.16)),
      backDecal: uploadMesh(gl, createQuad(1.94, 3.16, true)),
      dpadV: uploadMesh(gl, createRoundedBox(0.16, 0.49, 0.074, 0.028, 0.009, 4)),
      dpadH: uploadMesh(gl, createRoundedBox(0.49, 0.16, 0.074, 0.028, 0.009, 4)),
      dpadDecal: uploadMesh(gl, createQuad(0.48, 0.48)),
      faceBtn: uploadMesh(gl, createBeveledCylinder(0.145, 0.082, 0.016, 32)),
      faceBtnCap: uploadMesh(gl, createQuad(0.24, 0.24)),
      sysBtn: uploadMesh(gl, createRoundedBox(0.22, 0.078, 0.052, 0.038, 0.01, 5)),
      ledRing: uploadMesh(gl, createBeveledCylinder(0.042, 0.022, 0.006, 24)),
      ledCore: uploadMesh(gl, createBeveledCylinder(0.029, 0.028, 0.008, 24)),
      cartridge: uploadMesh(gl, createRoundedBox(1.16, 1.12, 0.14, 0.055, 0.014, 5)),
      cartLabel: uploadMesh(gl, createQuad(1.04, 1.0, true)),
    };

    const readShellColors = (): ShellPalette => {
      const cs = getComputedStyle(stageEl);
      return {
        shell: cs.getPropertyValue('--v2-shell').trim() || '#d9d1bc',
        shadow: cs.getPropertyValue('--v2-shadow').trim() || '#9eaa9c',
        ink: cs.getPropertyValue('--v2-ink').trim() || '#283b3e',
        face: cs.getPropertyValue('--v2-face').trim() || '#c36b5d',
      };
    };

    const titleEl = document.querySelector('.v2-session-id strong');
    const gameTitle = titleEl?.textContent?.trim() || 'SLOPBOY';

    let currentColors = readShellColors();
    let themeDirty = false;
    let frontDecalTex = createTextureFromCanvas(gl, renderFrontDecal(currentColors, gameTitle), false);
    let backDecalTex = createTextureFromCanvas(gl, renderBackDecal(currentColors), false);
    const bezelDecalTex = createTextureFromCanvas(gl, renderBezelDecal(), false);
    const dpadDecalTex = createTextureFromCanvas(gl, renderDpadDecal(), false);
    const btnATex = createTextureFromCanvas(gl, renderFaceButtonCap('A'), false);
    const btnBTex = createTextureFromCanvas(gl, renderFaceButtonCap('B'), false);
    const cartLabelTex = createTextureFromCanvas(gl, renderCartridgeLabel(gameTitle, '#5b7f6e'), false);

    // Watch stageEl style/class changes so switching shell finishes updates 3D on the very next frame
    const themeObserver = new MutationObserver(() => {
      themeDirty = true;
    });
    themeObserver.observe(stageEl, {attributes: true, attributeFilter: ['style', 'class']});

    // Live game screen texture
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

    // Measure the out-of-flow container (never the canvas itself) so setting
    // canvas.width / canvas.height can never cause a ResizeObserver feedback loop.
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
      shadowTint: [number, number, number] = defaultHemiBottom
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

      // Instantly rebuild shell decals whenever CSS palette variables change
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
          frontDecalTex = createTextureFromCanvas(gl, renderFrontDecal(currentColors, gameTitle), false);
          backDecalTex = createTextureFromCanvas(gl, renderBackDecal(currentColors), false);
        }
      }

      // Smooth orbit damping
      const o = orbitRef.current;
      o.yaw += (o.targetYaw - o.yaw) * 0.14;
      o.pitch += (o.targetPitch - o.pitch) * 0.14;
      o.distance += (o.targetDistance - o.distance) * 0.14;

      // Upload live game canvas frame (FX output if active, else raw 160x144 pixel frame)
      const fxCanvas = stageEl.querySelector<HTMLCanvasElement>('.v2-fx-output');
      const rawCanvas = stageEl.querySelector<HTMLCanvasElement>('.v2-raw-frame');
      const useFx = Boolean(fxCanvas && parseFloat(getComputedStyle(fxCanvas).opacity || '0') > 0.5 && fxCanvas.width > 0);
      const sourceCanvas = useFx ? fxCanvas : rawCanvas;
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

      // 1. Main chassis (matte/satin finish + --v2-shadow underside tint)
      drawPart(meshes.chassis, root, [...shellRgb, 1], shellRoughness, 0, null, chassisShadowTint);

      // 2. Printed front & back decals
      drawPart(meshes.frontDecal, mat4Multiply(root, mat4Translate(0, 0, 0.212)), [1, 1, 1, 1], shellRoughness, 0, frontDecalTex);
      drawPart(meshes.backDecal, mat4Multiply(root, mat4Translate(0, 0, -0.212)), [1, 1, 1, 1], shellRoughness, 0, backDecalTex);

      // 3. Recessed dark screen bezel, bezel typography decal, and LCD cavity
      drawPart(meshes.bezel, mat4Multiply(root, mat4Translate(0, 0.46, 0.214)), [0.14, 0.20, 0.22, 1], 0.36);
      drawPart(meshes.bezelDecal, mat4Multiply(root, mat4Translate(0, 0.46, 0.237)), [1, 1, 1, 1], 0.36, 0.12, bezelDecalTex);
      drawPart(meshes.screenWell, mat4Multiply(root, mat4Translate(0, 0.46, 0.236)), [0.05, 0.09, 0.10, 1], 0.42);

      // 4. Live game LCD display
      drawPart(meshes.screenQuad, mat4Multiply(root, mat4Translate(0, 0.46, 0.247)), [1, 1, 1, 1], 0.14, 0.86, screenTex);

      // 5. Power LED (recessed dark ring + glowing green lens inside PWR capsule)
      drawPart(meshes.ledRing, mat4Multiply(root, mat4Translate(0.75, 1.31, 0.212)), [0.16, 0.25, 0.18, 1], 0.4);
      drawPart(meshes.ledCore, mat4Multiply(root, mat4Translate(0.75, 1.31, 0.215)), [0.68, 0.94, 0.34, 1], 0.18, 0.88);

      // 6. Interactive tilting D-Pad + directional arrows & center dimple
      const tiltX = (keys.has('DOWN') ? 0.15 : 0) - (keys.has('UP') ? 0.15 : 0);
      const tiltY = (keys.has('RIGHT') ? 0.15 : 0) - (keys.has('LEFT') ? 0.15 : 0);
      const dpadModel = mat4Multiply(
        mat4Multiply(root, mat4Translate(-0.48, -0.58, 0.224)),
        mat4Multiply(mat4RotateX(tiltX), mat4RotateY(tiltY))
      );
      drawPart(meshes.dpadV, dpadModel, [0.16, 0.23, 0.25, 1], 0.38);
      drawPart(meshes.dpadH, dpadModel, [0.16, 0.23, 0.25, 1], 0.38);
      drawPart(meshes.dpadDecal, mat4Multiply(dpadModel, mat4Translate(0, 0, 0.0385)), [1, 1, 1, 1], 0.4, 0.15, dpadDecalTex);

      // 7. Interactive A & B buttons with white printed legends on caps
      const bPress = keys.has('B') ? -0.028 : 0;
      const aPress = keys.has('A') ? -0.028 : 0;
      const bModel = mat4Multiply(root, mat4Translate(0.31, -0.64, 0.226 + bPress));
      const aModel = mat4Multiply(root, mat4Translate(0.67, -0.50, 0.226 + aPress));
      drawPart(meshes.faceBtn, bModel, [...faceRgb, 1], 0.28);
      drawPart(meshes.faceBtnCap, mat4Multiply(bModel, mat4Translate(0, 0, 0.0425)), [1, 1, 1, 1], 0.3, 0.18, btnBTex);
      drawPart(meshes.faceBtn, aModel, [...faceRgb, 1], 0.28);
      drawPart(meshes.faceBtnCap, mat4Multiply(aModel, mat4Translate(0, 0, 0.0425)), [1, 1, 1, 1], 0.3, 0.18, btnATex);

      // 8. Interactive SELECT & START buttons
      const selPress = keys.has('SELECT') ? -0.02 : 0;
      const startPress = keys.has('START') ? -0.02 : 0;
      const selModel = mat4Multiply(mat4Multiply(root, mat4Translate(-0.27, -1.16, 0.222 + selPress)), mat4RotateZ(0.34));
      const startModel = mat4Multiply(mat4Multiply(root, mat4Translate(0.09, -1.16, 0.222 + startPress)), mat4RotateZ(0.34));
      drawPart(meshes.sysBtn, selModel, [0.34, 0.41, 0.43, 1], 0.46);
      drawPart(meshes.sysBtn, startModel, [0.34, 0.41, 0.43, 1], 0.46);

      // 9. Rear-inserted 3D Cartridge + label
      drawPart(meshes.cartridge, mat4Multiply(root, mat4Translate(0, 0.96, -0.20)), [0.21, 0.28, 0.30, 1], 0.48);
      drawPart(meshes.cartLabel, mat4Multiply(root, mat4Translate(0, 0.96, -0.272)), [1, 1, 1, 1], 0.32, 0.1, cartLabelTex);
    };

    raf = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      themeObserver.disconnect();
      Object.values(meshes).forEach(m => m.dispose());
      gl.deleteTexture(frontDecalTex);
      gl.deleteTexture(backDecalTex);
      gl.deleteTexture(bezelDecalTex);
      gl.deleteTexture(dpadDecalTex);
      gl.deleteTexture(btnATex);
      gl.deleteTexture(btnBTex);
      gl.deleteTexture(cartLabelTex);
      gl.deleteTexture(screenTex);
      gl.deleteProgram(program);
    };
  }, [stageEl]);

  const hitTestPointer = (clientX: number, clientY: number): HandheldButton | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const o = orbitRef.current;
    return pickHandheldButton(clientX, clientY, canvas.getBoundingClientRect(), o.yaw, o.pitch, o.distance);
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const hit = hitTestPointer(e.clientX, e.clientY);
    if (hit) {
      pointerButtonsRef.current.set(e.pointerId, hit);
      pressedRef.current.add(hit);
      dispatchHandheldKey(hit, 'keydown');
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
    // Slide-across support for the 3D D-Pad
    const activeBtn = pointerButtonsRef.current.get(e.pointerId);
    if (activeBtn) {
      if (DPAD_BUTTONS.has(activeBtn)) {
        const nextHit = hitTestPointer(e.clientX, e.clientY);
        if (nextHit && DPAD_BUTTONS.has(nextHit) && nextHit !== activeBtn) {
          dispatchHandheldKey(activeBtn, 'keyup');
          pressedRef.current.delete(activeBtn);
          pointerButtonsRef.current.set(e.pointerId, nextHit);
          pressedRef.current.add(nextHit);
          dispatchHandheldKey(nextHit, 'keydown');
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
        dispatchHandheldKey(activeBtn, 'keyup');
      }
      return;
    }
    if (orbitRef.current.draggingPointerId === e.pointerId) {
      orbitRef.current.draggingPointerId = null;
    }
  };

  const onDoubleClick = (e: ReactMouseEvent<HTMLCanvasElement>) => {
    // Do not reset camera when rapidly double-tapping a playable 3D button
    if (hitTestPointer(e.clientX, e.clientY)) return;
    setPreset(0, 0, 4.95);
  };

  const onWheel = (e: ReactWheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const o = orbitRef.current;
    o.targetDistance = Math.max(2.9, Math.min(7.8, o.targetDistance + e.deltaY * 0.003));
  };

  const setPreset = (yaw: number, pitch: number, dist = 5.15) => {
    orbitRef.current.targetYaw = yaw;
    orbitRef.current.targetPitch = pitch;
    orbitRef.current.targetDistance = dist;
  };
  const nudgeZoom = (delta: number) => {
    orbitRef.current.targetDistance = Math.max(2.9, Math.min(7.8, orbitRef.current.targetDistance + delta));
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
        aria-label="Interactive 3D Slopboy 1000 handheld. Tap or click the 3D buttons to play, drag anywhere else to rotate 360 degrees, and scroll to zoom."
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={onDoubleClick}
        onWheel={onWheel}
      />
      <div className="v2-3d-hud-bar" role="group" aria-label="3D view camera controls">
        <button type="button" onClick={() => setPreset(0, 0, 4.85)}>Front</button>
        <button type="button" onClick={() => setPreset(Math.PI, 0.06, 5.1)}>Back</button>
        <button type="button" onClick={() => setPreset(0.45, 0.14, 5.0)}>3/4</button>
        <span className="v2-3d-sep" aria-hidden="true" />
        <button type="button" aria-label="Zoom in 3D handheld" onClick={() => nudgeZoom(-0.55)}>+</button>
        <button type="button" aria-label="Zoom out 3D handheld" onClick={() => nudgeZoom(0.55)}>−</button>
      </div>
    </div>
  );
}
