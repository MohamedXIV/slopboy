'use client';

import {useEffect,useRef,useState,type PointerEvent as ReactPointerEvent,type WheelEvent as ReactWheelEvent} from 'react';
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
import {renderBackDecal,renderCartridgeLabel,renderFrontDecal} from './slopboy-3d-textures';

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

  // 3-point studio lighting (warm key, cool fill, crisp rim)
  vec3 L1 = normalize(vec3(2.8, 3.6, 4.2));
  vec3 L2 = normalize(vec3(-3.4, 1.2, 2.5));
  vec3 L3 = normalize(vec3(0.4, 2.2, -4.0));

  float diff1 = max(dot(N, L1), 0.0);
  float diff2 = max(dot(N, L2), 0.0);
  float diff3 = max(dot(N, L3), 0.0);

  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);
  float shininess = mix(96.0, 10.0, clamp(uRoughness, 0.05, 1.0));
  float specStrength = mix(0.42, 0.06, clamp(uRoughness, 0.05, 1.0));
  float spec1 = pow(max(dot(N, H1), 0.0), shininess) * specStrength;
  float spec2 = pow(max(dot(N, H2), 0.0), shininess * 0.6) * specStrength * 0.45;
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2) * (0.14 * (1.0 - uRoughness * 0.5));

  vec3 hemi = mix(vec3(0.24, 0.29, 0.30), vec3(0.48, 0.52, 0.49), N.y * 0.5 + 0.5);
  vec3 lit = base.rgb * (hemi + diff1 * vec3(0.76, 0.75, 0.71) + diff2 * vec3(0.26, 0.32, 0.34) + diff3 * vec3(0.32, 0.38, 0.35));
  lit += vec3(1.0, 0.99, 0.95) * (spec1 + spec2) + vec3(0.84, 0.94, 0.86) * fresnel;

  vec3 finalRgb = mix(lit, base.rgb + vec3(spec1 * 0.28 + fresnel * 0.25), clamp(uEmissive, 0.0, 1.0));
  fragColor = vec4(finalRgb, base.a);
}
`;

const KEY_INPUTS: Record<string, string> = {
  ArrowUp: 'UP', ArrowDown: 'DOWN', ArrowLeft: 'LEFT', ArrowRight: 'RIGHT',
  KeyW: 'UP', KeyS: 'DOWN', KeyA: 'LEFT', KeyD: 'RIGHT',
  KeyZ: 'A', KeyJ: 'A', Space: 'A',
  KeyX: 'B', KeyK: 'B', ShiftLeft: 'B',
  Enter: 'START', Backspace: 'SELECT',
};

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

export default function Slopboy3DStage({stageEl}: {stageEl: HTMLElement}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [webglError, setWebglError] = useState(false);

  // Orbit state stored in refs for zero-re-render 60fps animation
  const orbitRef = useRef({
    yaw: 0.22,
    pitch: 0.08,
    distance: 5.15,
    targetYaw: 0.22,
    targetPitch: 0.08,
    targetDistance: 5.15,
    dragging: false,
    lastX: 0,
    lastY: 0,
  });
  const pressedRef = useRef(new Set<string>());

  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      const btn = KEY_INPUTS[e.code];
      if (btn) pressedRef.current.add(btn);
    };
    const onUp = (e: KeyboardEvent) => {
      const btn = KEY_INPUTS[e.code];
      if (btn) pressedRef.current.delete(btn);
    };
    const onBlur = () => pressedRef.current.clear();
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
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

    // Build all procedural 3D meshes for Slopboy 1000
    const meshes = {
      chassis: uploadMesh(gl, createRoundedBox(2.0, 3.22, 0.46, 0.21, 0.055, 6)),
      bezel: uploadMesh(gl, createRoundedBox(1.62, 1.48, 0.06, 0.11, 0.02, 5)),
      screenWell: uploadMesh(gl, createRoundedBox(1.36, 1.22, 0.02, 0.05, 0.008, 4)),
      screenQuad: uploadMesh(gl, createQuad(1.28, 1.152)),
      frontDecal: uploadMesh(gl, createQuad(1.92, 3.14)),
      backDecal: uploadMesh(gl, createQuad(1.92, 3.14, true)),
      dpadWell: uploadMesh(gl, createBeveledCylinder(0.32, 0.02, 0.008, 28)),
      dpadV: uploadMesh(gl, createRoundedBox(0.155, 0.48, 0.085, 0.032, 0.014, 3)),
      dpadH: uploadMesh(gl, createRoundedBox(0.48, 0.155, 0.085, 0.032, 0.014, 3)),
      faceBtn: uploadMesh(gl, createBeveledCylinder(0.142, 0.095, 0.024, 28)),
      sysBtn: uploadMesh(gl, createRoundedBox(0.22, 0.082, 0.06, 0.04, 0.015, 4)),
      led: uploadMesh(gl, createBeveledCylinder(0.038, 0.03, 0.01, 20)),
      cartridge: uploadMesh(gl, createRoundedBox(1.16, 1.12, 0.15, 0.06, 0.018, 4)),
      cartLabel: uploadMesh(gl, createQuad(1.04, 1.0, true)),
    };

    const readShellColors = () => {
      const cs = getComputedStyle(stageEl);
      return {
        shell: cs.getPropertyValue('--v2-shell').trim() || '#d9d1bc',
        ink: cs.getPropertyValue('--v2-ink').trim() || '#283b3e',
        face: cs.getPropertyValue('--v2-face').trim() || '#c36b5d',
      };
    };

    const titleEl = document.querySelector('.v2-session-id strong');
    const gameTitle = titleEl?.textContent?.trim() || 'SLOPBOY';

    let currentColors = readShellColors();
    let frontDecalTex = createTextureFromCanvas(gl, renderFrontDecal(currentColors, gameTitle), false);
    let backDecalTex = createTextureFromCanvas(gl, renderBackDecal(currentColors), false);
    const cartLabelTex = createTextureFromCanvas(gl, renderCartridgeLabel(gameTitle, '#5b7f6e'), false);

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
      rough: gl.getUniformLocation(program, 'uRoughness'),
      emissive: gl.getUniformLocation(program, 'uEmissive'),
      useTex: gl.getUniformLocation(program, 'uUseTexture'),
      tex: gl.getUniformLocation(program, 'uTexture'),
    };

    const syncSize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };
    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(canvas);

    let shellCheckFrame = 0;
    let raf = 0;

    const drawPart = (
      mesh: GpuMesh,
      model: Mat4,
      color: [number, number, number, number],
      roughness: number,
      emissive = 0,
      texture: WebGLTexture | null = null
    ) => {
      gl.uniformMatrix4fv(loc.model, false, model);
      gl.uniform4f(loc.color, color[0], color[1], color[2], color[3]);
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

      // Re-check shell palette periodically so switching shells updates the 3D model live
      if (++shellCheckFrame % 20 === 0) {
        const next = readShellColors();
        if (next.shell !== currentColors.shell || next.face !== currentColors.face) {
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
      const faceRgb = hexToRgb(currentColors.face, [0.76, 0.42, 0.36]);
      const keys = pressedRef.current;

      // 1. Main chassis
      drawPart(meshes.chassis, root, [...shellRgb, 1], 0.56);

      // 2. Printed front & back decals
      drawPart(meshes.frontDecal, mat4Multiply(root, mat4Translate(0, 0, 0.233)), [1, 1, 1, 1], 0.6, 0, frontDecalTex);
      drawPart(meshes.backDecal, mat4Multiply(root, mat4Translate(0, 0, -0.233)), [1, 1, 1, 1], 0.6, 0, backDecalTex);

      // 3. Recessed screen bezel & cavity
      drawPart(meshes.bezel, mat4Multiply(root, mat4Translate(0, 0.50, 0.232)), [0.15, 0.21, 0.23, 1], 0.36);
      drawPart(meshes.screenWell, mat4Multiply(root, mat4Translate(0, 0.50, 0.258)), [0.06, 0.10, 0.11, 1], 0.4);

      // 4. Live game LCD display
      drawPart(meshes.screenQuad, mat4Multiply(root, mat4Translate(0, 0.50, 0.271)), [1, 1, 1, 1], 0.12, 0.82, screenTex);

      // 5. Power LED (glowing green)
      drawPart(meshes.led, mat4Multiply(root, mat4Translate(0.76, 1.33, 0.232)), [0.76, 0.95, 0.38, 1], 0.2, 0.85);

      // 6. D-Pad well + interactive tilting D-Pad
      drawPart(meshes.dpadWell, mat4Multiply(root, mat4Translate(-0.49, -0.58, 0.232)), [0.18, 0.24, 0.24, 0.35], 0.7);
      const tiltX = (keys.has('DOWN') ? 0.16 : 0) - (keys.has('UP') ? 0.16 : 0);
      const tiltY = (keys.has('RIGHT') ? 0.16 : 0) - (keys.has('LEFT') ? 0.16 : 0);
      const dpadModel = mat4Multiply(
        mat4Multiply(root, mat4Translate(-0.49, -0.58, 0.245)),
        mat4Multiply(mat4RotateX(tiltX), mat4RotateY(tiltY))
      );
      drawPart(meshes.dpadV, dpadModel, [0.17, 0.24, 0.25, 1], 0.38);
      drawPart(meshes.dpadH, dpadModel, [0.17, 0.24, 0.25, 1], 0.38);

      // 7. Interactive A & B buttons (press inward when held)
      const bPress = keys.has('B') ? -0.032 : 0;
      const aPress = keys.has('A') ? -0.032 : 0;
      drawPart(meshes.faceBtn, mat4Multiply(root, mat4Translate(0.31, -0.63, 0.248 + bPress)), [...faceRgb, 1], 0.26);
      drawPart(meshes.faceBtn, mat4Multiply(root, mat4Translate(0.67, -0.49, 0.248 + aPress)), [...faceRgb, 1], 0.26);

      // 8. Interactive SELECT & START buttons
      const selPress = keys.has('SELECT') ? -0.022 : 0;
      const startPress = keys.has('START') ? -0.022 : 0;
      const selModel = mat4Multiply(mat4Multiply(root, mat4Translate(-0.26, -1.16, 0.242 + selPress)), mat4RotateZ(0.34));
      const startModel = mat4Multiply(mat4Multiply(root, mat4Translate(0.09, -1.16, 0.242 + startPress)), mat4RotateZ(0.34));
      drawPart(meshes.sysBtn, selModel, [0.36, 0.43, 0.44, 1], 0.44);
      drawPart(meshes.sysBtn, startModel, [0.36, 0.43, 0.44, 1], 0.44);

      // 9. Rear-inserted 3D Cartridge + label
      drawPart(meshes.cartridge, mat4Multiply(root, mat4Translate(0, 0.96, -0.22)), [0.21, 0.28, 0.30, 1], 0.48);
      drawPart(meshes.cartLabel, mat4Multiply(root, mat4Translate(0, 0.96, -0.298)), [1, 1, 1, 1], 0.32, 0.1, cartLabelTex);
    };

    raf = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      Object.values(meshes).forEach(m => m.dispose());
      gl.deleteTexture(frontDecalTex);
      gl.deleteTexture(backDecalTex);
      gl.deleteTexture(cartLabelTex);
      gl.deleteTexture(screenTex);
      gl.deleteProgram(program);
    };
  }, [stageEl]);

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    orbitRef.current.dragging = true;
    orbitRef.current.lastX = e.clientX;
    orbitRef.current.lastY = e.clientY;
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const o = orbitRef.current;
    if (!o.dragging) return;
    const dx = e.clientX - o.lastX;
    const dy = e.clientY - o.lastY;
    o.lastX = e.clientX;
    o.lastY = e.clientY;
    o.targetYaw += dx * 0.01;
    o.targetPitch = Math.max(-1.25, Math.min(1.25, o.targetPitch + dy * 0.01));
  };
  const onPointerUp = () => {
    orbitRef.current.dragging = false;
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
    <div className="v2-3d-stage" data-testid="slopboy-3d-stage">
      <canvas
        ref={canvasRef}
        className="v2-3d-canvas"
        aria-label="Interactive 3D Slopboy 1000 handheld. Drag to rotate 360 degrees, scroll to zoom, and play with keyboard or gamepad."
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={() => setPreset(0, 0, 4.95)}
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
