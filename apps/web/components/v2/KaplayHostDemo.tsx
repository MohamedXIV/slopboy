'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import {
  V2_DEVICE_1000,
  getV2DefaultPalette,
  getV2DeviceShowcase,
  getV2HardwareProfile,
} from '@slopboy/hardware/v2';
import { rasterizeFrame } from '@slopboy/runtime/protocol';
import { HostSession, type HostAudioTone, type InputName } from '@slopboy/runtime/host-api';
import { createSlopboySoundEngine, type HostSfxRequest, type SlopboySoundEngine } from '@slopboy/runtime/sound-bank';
import { KaplayEngineAdapter, type KaplayDiagnostics } from '@slopboy/runtime/kaplay-adapter';
import { browserSaveDriver } from '@slopboy/runtime/save-store';
import { saveCapturedThumbnail } from './library-ratings';
import { trackBrowserLaunch, trackBrowserPlaytime } from './library-history';
import type { Slopboy3DDeviceProfile } from './slopboy-3d-textures';
import type { HandheldButton } from './Slopboy3DStage';
import './v2-player-polish.css';
import './kaplay-host.css';
import './kaplay-host-modes.css';

const Slopboy3DStage = dynamic(() => import('./Slopboy3DStage'), {
  ssr: false,
  loading: () => (
    <div className="v2-3d-fallback" role="status">
      <strong>Loading 3D handheld…</strong>
    </div>
  ),
});

// Exact immutable identifiers from the checked-in vetted example manifests.
// These are not public catalog entries and no untrusted source is accepted.
const VETTED_CARTRIDGES = [
  {
    id: 'pocket-pulse',
    title: 'Pocket Pulse',
    deviceProfile: 'slopboy-pocket',
    gameId: 'f8a1c3d5-4e62-4b97-8c14-9e2a5f38b712',
    revisionId: 'c1e4a8b2-7d39-4f56-9a21-8b4c6e30d914',
    sandboxUrl: '/v2/kaplay-pocket-pulse.html',
    serial: 'SB-002PKT',
  },
  {
    id: 'neon-drift',
    title: 'Neon Drift',
    deviceProfile: 'slopboy-wide',
    gameId: 'd5e2a4b8-9c13-4f76-a208-7b3e6d91c405',
    revisionId: 'a8c1f6e2-4d95-4b30-9e74-6c2a8f15d906',
    sandboxUrl: '/v2/kaplay-neon-drift.html',
    serial: 'SB-003WDE',
  },
  {
    id: 'prism-realm',
    title: 'Prism Realm',
    deviceProfile: 'slopboy-fold',
    gameId: 'e6f9b3c4-7a28-4d51-b936-8d4c2a70e507',
    revisionId: 'b9d4e7a1-5f82-4c63-8a19-7e3b9c24f808',
    sandboxUrl: '/v2/kaplay-prism-realm.html',
    serial: 'SB-004FSP',
  },
  {
    id: 'crypt-blade',
    title: 'Crypt Blade',
    deviceProfile: 'slopboy-1000',
    gameId: 'b4c8e1f2-3a7d-4e91-9b52-8f60a1c3d401',
    revisionId: 'e9a2d5c8-6b14-4f3a-a87c-2d4e9b10f502',
    sandboxUrl: '/v2/kaplay-crypt-blade.html',
    serial: 'SB-001000',
  },
  {
    id: 'sky-climber',
    title: 'Sky Climber',
    deviceProfile: 'slopboy-1000',
    gameId: 'c7f3a9d1-8e25-4b6c-8a41-5e9d2c70b603',
    revisionId: 'f2b6d8e4-1c93-4a75-b619-3a8f4e21c704',
    sandboxUrl: '/v2/kaplay-sky-climber.html',
    serial: 'SB-001000',
  },
  {
    id: 'gem-miner',
    title: 'Gem Miner',
    deviceProfile: 'slopboy-1000',
    gameId: '39b1f7c2-9a4d-45e8-b8c1-6204d9c3a810',
    revisionId: 'c8d9e0f1-2345-4678-9012-345678abcdef',
    sandboxUrl: '/v2/kaplay-gem-miner.html',
    serial: 'SB-001000',
  },
  {
    id: 'star-hopper',
    title: 'Star Hopper',
    deviceProfile: 'slopboy-1000',
    gameId: '7a4e2c18-5f3b-4d90-a612-8b3d1e4f9c20',
    revisionId: 'd1e2f3a4-5678-49ab-8cde-0123456789ab',
    sandboxUrl: '/v2/kaplay-star-hopper.html',
    serial: 'SB-001000',
  },
] as const;

type CartridgeKey = (typeof VETTED_CARTRIDGES)[number]['id'];
type ShellViewMode = '2d' | '2.5d' | '3d';

const KEYS: Record<string, InputName> = {
  ArrowUp: 'UP', ArrowDown: 'DOWN', ArrowLeft: 'LEFT', ArrowRight: 'RIGHT',
  KeyW: 'UP', KeyS: 'DOWN', KeyA: 'LEFT', KeyD: 'RIGHT',
  Space: 'A', KeyZ: 'A', KeyJ: 'A', KeyX: 'B', KeyK: 'B', ShiftLeft: 'B',
  Enter: 'START', Backspace: 'SELECT',
};

const DPAD_BUTTONS: ReadonlyArray<{ name: InputName; label: string; className: string }> = [
  { name: 'UP', label: 'Up', className: 'north' },
  { name: 'LEFT', label: 'Left', className: 'west' },
  { name: 'RIGHT', label: 'Right', className: 'east' },
  { name: 'DOWN', label: 'Down', className: 'south' },
];

const ANGLE_PRESETS = [
  { id: 'flat', label: 'Front', rx: 0, ry: 0 },
  { id: 'hero', label: 'Hero 2.5D', rx: -7, ry: 16 },
  { id: 'left', label: 'Left 2.5D', rx: -6, ry: -18 },
  { id: 'profile', label: 'Profile', rx: -4, ry: 32 },
] as const;

const SHELL_DEPTH_LAYERS = [1, 2, 3, 4, 5, 6, 7, 8] as const;
const FOLD_LID_DEPTH_LAYERS = [1, 2, 3, 4, 5] as const;

function getDefaultPaletteIdForDevice(deviceProfile: string): string {
  const hw = getV2HardwareProfile(deviceProfile) ?? V2_DEVICE_1000;
  const sc = getV2DeviceShowcase(hw.id);
  return sc?.defaultPaletteId ?? sc?.palettes[0]?.id ?? 'moss';
}

function getDefaultShellIdForDevice(deviceProfile: string): string {
  const hw = getV2HardwareProfile(deviceProfile) ?? V2_DEVICE_1000;
  const sc = getV2DeviceShowcase(hw.id);
  return sc?.defaultShellId ?? sc?.shells[0]?.id ?? 'bone';
}

function to3DDeviceProfile(id: string): Slopboy3DDeviceProfile {
  if (id === 'slopboy-pocket' || id === 'slopboy-wide' || id === 'slopboy-fold') return id;
  return 'slopboy-1000';
}

export default function KaplayHostDemo({ initialCartridge }: { initialCartridge?: string }) {
  const defaultCartridge: CartridgeKey =
    VETTED_CARTRIDGES.find(c => c.id === initialCartridge)?.id ?? 'gem-miner';
  const defaultDeviceProfile =
    VETTED_CARTRIDGES.find(c => c.id === defaultCartridge)?.deviceProfile ?? 'slopboy-1000';

  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageEl, setStageEl] = useState<HTMLDivElement | null>(null);
  const attachStageRef = useCallback((node: HTMLDivElement | null) => {
    stageRef.current = node;
    setStageEl(node);
  }, []);

  const sandbox = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const session = useRef<HostSession | null>(null);
  const soundEngine = useRef<SlopboySoundEngine | null>(null);
  const held = useRef(new Set<InputName>());
  const lastFrame = useRef<Uint8Array | null>(null);
  const orbitDrag = useRef<{ active: boolean; startX: number; startY: number; baseRx: number; baseRy: number }>({
    active: false,
    startX: 0,
    startY: 0,
    baseRx: 0,
    baseRy: 0,
  });

  const [cartridgeId, setCartridgeId] = useState<CartridgeKey>(defaultCartridge);
  const [insertEpoch, setInsertEpoch] = useState(0);
  const activeCartridge = VETTED_CARTRIDGES.find(c => c.id === cartridgeId) ?? VETTED_CARTRIDGES[0];

  const hardware = useMemo(
    () => getV2HardwareProfile(activeCartridge.deviceProfile) ?? V2_DEVICE_1000,
    [activeCartridge.deviceProfile],
  );
  const showcase = useMemo(() => getV2DeviceShowcase(hardware.id), [hardware.id]);
  const devicePalettes = useMemo(() => showcase?.palettes ?? [], [showcase]);
  const deviceShells = useMemo(() => showcase?.shells ?? [], [showcase]);

  const [paletteId, setPaletteId] = useState<string>(() => getDefaultPaletteIdForDevice(defaultDeviceProfile));
  const [shellId, setShellId] = useState<string>(() => getDefaultShellIdForDevice(defaultDeviceProfile));

  const activePalette = useMemo(
    () => devicePalettes.find(p => p.id === paletteId) ?? devicePalettes[0],
    [devicePalettes, paletteId],
  );
  const activeShell = useMemo(
    () => deviceShells.find(s => s.id === shellId) ?? deviceShells[0],
    [deviceShells, shellId],
  );

  const activePaletteColorsRef = useRef<readonly string[]>(
    activePalette?.colors ?? getV2DefaultPalette(hardware.id),
  );
  const hardwareRef = useRef(hardware);

  const [muted, setMuted] = useState(false);
  const mutedRef = useRef(false);
  const [state, setState] = useState('booting');
  const [error, setError] = useState('');
  const [frames, setFrames] = useState(0);
  const [presentFps, setPresentFps] = useState(0);
  const fpsWindow = useRef({ time: 0, frames: 0 });
  const [diagnostics, setDiagnostics] = useState<KaplayDiagnostics | null>(null);
  const [heldButtons, setHeldButtons] = useState<readonly InputName[]>([]);

  // Unified 2D / 2.5D / 3D shell modes + Game only
  const [shellMode, setShellMode] = useState<ShellViewMode>('2d');
  const [gameOnly, setGameOnly] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [tiltRx, setTiltRx] = useState(-6);
  const [tiltRy, setTiltRy] = useState(14);
  const [lidAngle, setLidAngle] = useState(16);
  const [isDragging3d, setIsDragging3d] = useState(false);

  const getSoundEngine = useCallback(() => {
    if (!soundEngine.current) {
      soundEngine.current = createSlopboySoundEngine({ mode: 'hybrid' });
    }
    return soundEngine.current;
  }, []);

  const playHostTone = useCallback((tone: HostAudioTone) => {
    getSoundEngine().playTone(tone);
  }, [getSoundEngine]);

  const playHostSfx = useCallback((sfx: HostSfxRequest) => {
    getSoundEngine().playSfx(sfx);
  }, [getSoundEngine]);

  const paint = useCallback((pixels: Uint8Array) => {
    const ctx = canvas.current?.getContext('2d', { alpha: false });
    if (!ctx) return;
    const { width, height } = hardwareRef.current.display;
    const colors = activePaletteColorsRef.current;
    if (pixels.byteLength !== width * height) return;
    ctx.imageSmoothingEnabled = false;
    ctx.putImageData(rasterizeFrame(pixels, width, height, colors), 0, 0);
  }, []);

  useEffect(() => {
    hardwareRef.current = hardware;
    activePaletteColorsRef.current = activePalette?.colors ?? getV2DefaultPalette(hardware.id);
    if (lastFrame.current) paint(lastFrame.current);
  }, [activePalette, hardware, paint]);

  useEffect(() => {
    mutedRef.current = muted;
    session.current?.setMuted(muted);
  }, [muted]);

  useEffect(() => {
    const onFs = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  useEffect(() => {
    const target = sandbox.current;
    const heldSet = held.current;
    if (!target) return;
    let live = true;
    let lastTick = Date.now();
    let playtimeTimer: number | null = null;
    lastFrame.current = null;
    fpsWindow.current = { time: 0, frames: 0 };
    const capturePalette = getV2DefaultPalette(hardware.id);
    const adapter = new KaplayEngineAdapter({
      container: target,
      sandboxUrl: activeCartridge.sandboxUrl,
      palette: capturePalette,
      onDiagnostics: metric => {
        if (!live) return;
        if (metric.framesDelivered === 25 && canvas.current) {
          try {
            saveCapturedThumbnail(activeCartridge.gameId, canvas.current.toDataURL('image/png'));
          } catch {
            // Ignore canvas capture errors
          }
        }
        if (metric.framesDelivered % 5 === 0) {
          setFrames(metric.framesDelivered);
          setDiagnostics(metric);
          const now = performance.now();
          const previous = fpsWindow.current;
          if (previous.time === 0) fpsWindow.current = { time: now, frames: metric.framesDelivered };
          else if (now - previous.time >= 1000) {
            setPresentFps(Math.round((metric.framesDelivered - previous.frames) * 1000 / (now - previous.time)));
            fpsWindow.current = { time: now, frames: metric.framesDelivered };
          }
        }
      },
    });
    const host = new HostSession({
      gameId: activeCartridge.gameId,
      revisionId: activeCartridge.revisionId,
      hardware,
      adapter,
      saveDriver: browserSaveDriver,
      muted: mutedRef.current,
      onFrame: pixels => {
        lastFrame.current = new Uint8Array(pixels);
        paint(pixels);
      },
      onTone: playHostTone,
      onSfx: playHostSfx,
      onStateChange: next => { if (live) setState(next); },
      onError: e => { if (live) setError(e.message); },
    });
    session.current = host;
    void (async () => {
      try {
        await host.init();
        if (!live) return;
        await host.start();
        if (!live) return;
        trackBrowserLaunch(activeCartridge.gameId);
        lastTick = Date.now();
        playtimeTimer = window.setInterval(() => {
          const now = Date.now();
          const elapsed = now - lastTick;
          lastTick = now;
          if (document.visibilityState === 'visible' && host.state === 'running') {
            trackBrowserPlaytime(activeCartridge.gameId, elapsed);
          }
        }, 10_000);
      } catch (e) {
        if (live) setError(String(e));
      }
    })();
    return () => {
      live = false;
      if (playtimeTimer !== null) window.clearInterval(playtimeTimer);
      const elapsed = Date.now() - lastTick;
      if (elapsed > 500 && document.visibilityState === 'visible') {
        trackBrowserPlaytime(activeCartridge.gameId, elapsed);
      }
      heldSet.clear();
      session.current = null;
      void host.dispose();
    };
  }, [activeCartridge, hardware, paint, playHostTone, playHostSfx]);

  const syncButtons = useCallback(() => {
    const list = [...held.current];
    session.current?.setButtons(list);
    setHeldButtons(list);
  }, []);

  const press = useCallback((key: InputName) => {
    held.current.add(key);
    syncButtons();
  }, [syncButtons]);

  const release = useCallback((key: InputName) => {
    held.current.delete(key);
    syncButtons();
  }, [syncButtons]);

  const handle3DButton = useCallback((btn: HandheldButton, isDown: boolean) => {
    if (isDown) press(btn);
    else release(btn);
  }, [press, release]);

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (
        event.repeat || event.altKey || event.ctrlKey || event.metaKey ||
        (event.target instanceof HTMLElement && event.target.closest('input,textarea,select'))
      ) return;
      const key = KEYS[event.code];
      if (key) { event.preventDefault(); press(key); }
    };
    const up = (event: KeyboardEvent) => {
      const key = KEYS[event.code];
      if (key) { event.preventDefault(); release(key); }
    };
    const reset = () => {
      held.current.clear();
      syncButtons();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', reset);
    };
  }, [press, release, syncButtons]);

  const downPointer = (key: InputName) => (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    press(key);
  };

  const upPointer = (key: InputName) => (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    release(key);
  };

  const onStagePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (gameOnly || shellMode !== '2.5d') return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('button,input,select,a')) return;
    orbitDrag.current = {
      active: true,
      startX: event.clientX,
      startY: event.clientY,
      baseRx: tiltRx,
      baseRy: tiltRy,
    };
    setIsDragging3d(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onStagePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!orbitDrag.current.active) return;
    const dx = event.clientX - orbitDrag.current.startX;
    const dy = event.clientY - orbitDrag.current.startY;
    const nextRy = Math.max(-42, Math.min(42, Math.round(orbitDrag.current.baseRy + dx * 0.35)));
    const nextRx = Math.max(-28, Math.min(28, Math.round(orbitDrag.current.baseRx - dy * 0.28)));
    setTiltRx(nextRx);
    setTiltRy(nextRy);
  };

  const onStagePointerUp = () => {
    if (!orbitDrag.current.active) return;
    orbitDrag.current.active = false;
    setIsDragging3d(false);
  };

  const restart = () => {
    held.current.clear();
    syncButtons();
    setInsertEpoch(e => e + 1);
    void session.current?.restart();
  };

  const togglePause = () => {
    const host = session.current;
    if (host?.state === 'running') host.pause();
    else if (host?.state === 'paused') host.resume();
  };

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await stageRef.current?.requestFullscreen();
    } catch {
      // Ignore fullscreen denial
    }
  };

  const switchCartridge = (nextId: CartridgeKey) => {
    const nextCart = VETTED_CARTRIDGES.find(c => c.id === nextId) ?? VETTED_CARTRIDGES[0];
    held.current.clear();
    setHeldButtons([]);
    setError('');
    setFrames(0);
    setPresentFps(0);
    setDiagnostics(null);
    setState('booting');
    setCartridgeId(nextId);
    setInsertEpoch(e => e + 1);
    setPaletteId(getDefaultPaletteIdForDevice(nextCart.deviceProfile));
    setShellId(getDefaultShellIdForDevice(nextCart.deviceProfile));
  };

  const selectShellMode = (next: ShellViewMode) => {
    setGameOnly(false);
    setShellMode(next);
  };

  const renderControlBtn = (key: InputName, className: string, label: string) => {
    const active = heldButtons.includes(key);
    return (
      <button
        key={key}
        type="button"
        aria-label={label}
        aria-pressed={active}
        onPointerDown={downPointer(key)}
        onPointerUp={upPointer(key)}
        onPointerCancel={upPointer(key)}
        onLostPointerCapture={upPointer(key)}
        className={`kh-btn ${className}${active ? ' is-held' : ''}`}
      >
        {label}
      </button>
    );
  };

  const renderShellDepth = (layers: readonly number[] = SHELL_DEPTH_LAYERS) => (
    <>
      {layers.map(layer => (
        <div
          key={layer}
          className="kh-shell-slice"
          style={{ '--kh-layer': layer } as CSSProperties}
          aria-hidden="true"
        />
      ))}
      <div className="kh-shell-back" aria-hidden="true" />
    </>
  );

  const deviceLabel = showcase?.name ?? 'Slopboy 1000';
  const generation = showcase?.generation ?? 'GEN 01';
  const shellBase = activeShell?.base ?? '#d9d1bc';
  const shellShadow = activeShell?.shadow ?? '#9eaa9c';
  const shellInk = activeShell?.ink ?? '#243538';
  const shellButton = activeShell?.button ?? '#c35b52';
  const shellAccent = activeShell?.accent ?? '#607864';
  const lcdBg = activePalette?.colors[0] ?? '#141020';

  const isTilted25D = !gameOnly && shellMode === '2.5d';
  const isWebGL3D = !gameOnly && shellMode === '3d';

  const stageStyle = {
    '--kh-shell': shellBase,
    '--kh-shadow': shellShadow,
    '--kh-ink': shellInk,
    '--kh-btn': shellButton,
    '--kh-accent': shellAccent,
    '--kh-lcd-bg': lcdBg,
    '--kh-rx': `${isTilted25D ? tiltRx : 0}deg`,
    '--kh-ry': `${isTilted25D ? tiltRy : 0}deg`,
    '--kh-lid': `${isTilted25D ? lidAngle : 0}deg`,
    '--kh-glare-x': `${50 + (isTilted25D ? tiltRy * 1.1 : 0)}%`,
    '--kh-glare-y': `${30 - (isTilted25D ? tiltRx * 1.2 : 0)}%`,
  } as CSSProperties;

  const screenBlock = (
    <div className="kh-screen-bezel">
      <div className="kh-bezel-top" aria-hidden="true">
        <span className="kh-bezel-spec">
          {hardware.display.width}×{hardware.display.height} · {hardware.display.indexedColors} COLORS
        </span>
        <span className="kh-bezel-fx-tag">{activePalette?.name.toUpperCase() ?? 'INDEXED'}</span>
      </div>
      <div className="kh-display-well">
        <div
          className="kh-display"
          style={{ aspectRatio: `${hardware.display.width} / ${hardware.display.height}` }}
        >
          <canvas
            ref={canvas}
            width={hardware.display.width}
            height={hardware.display.height}
            role="img"
            aria-label={`${activeCartridge.title} ${deviceLabel} display`}
          />
          <div className="kh-display-glass" aria-hidden="true" />
        </div>
      </div>
      <div className="kh-screen-note" aria-hidden="true">
        <span className="kh-bezel-tick" />
        <span>{deviceLabel.toUpperCase()} · {showcase?.aspectRatio ?? '10:9'}</span>
        <span className="kh-bezel-tick" />
      </div>
    </div>
  );

  const dpadBlock = (
    <div className="kh-dpad-well">
      <div className="kh-dpad">
        {DPAD_BUTTONS.map(({ name, label, className }) => renderControlBtn(name, className, label))}
        <span className="kh-dpad-pivot" aria-hidden="true" />
      </div>
      <span className="kh-control-caption" aria-hidden="true">DIRECTIONAL</span>
    </div>
  );

  const facepadBlock = (
    <div className="kh-facepad-well">
      <div className="kh-facepad">
        <div className="kh-face-unit">
          {renderControlBtn('B', 'kh-b', 'B button')}
          <span className="kh-face-label" aria-hidden="true">B</span>
        </div>
        <div className="kh-face-unit">
          {renderControlBtn('A', 'kh-a', 'A button')}
          <span className="kh-face-label" aria-hidden="true">A</span>
        </div>
      </div>
    </div>
  );

  const systemButtonsBlock = (
    <div className="kh-system-cluster">
      <div className="kh-system-unit">
        {renderControlBtn('SELECT', 'kh-system', 'Select')}
        <span className="kh-system-label" aria-hidden="true">SELECT</span>
      </div>
      <div className="kh-system-unit">
        {renderControlBtn('START', 'kh-system', 'Start')}
        <span className="kh-system-label" aria-hidden="true">START</span>
      </div>
    </div>
  );

  const speakerSlits = (
    <div className="kh-speaker" aria-hidden="true">
      <i /><i /><i /><i /><i /><i />
    </div>
  );

  const speakerDots = (
    <div className="kh-speaker-dots" aria-hidden="true">
      <i /><i /><i /><i /><i /><i /><i /><i /><i />
    </div>
  );

  return (
    <main className="kh-player">
      <section className="kh-toolbar" aria-label="Active handheld session">
        <div className="kh-session-id">
          <span className="kh-toolbar-kicker">
            CARTRIDGE INSERTED / {deviceLabel.toUpperCase()} ({generation}) · KAPLAY
          </span>
          <h1>{activeCartridge.title}</h1>
        </div>
        <div className="kh-toolbar-actions">
          <Link href="/devices" className="kh-nav-pill">Hardware Lineup</Link>
          <Link href="/library" className="kh-nav-pill">Full Library</Link>
        </div>
      </section>

      <div className="kh-player-grid">
        <section className="kh-device-section" aria-label="Interactive virtual handheld">
          <div className="kh-topline">
            <div className="kh-topline-left">
              <span className="kh-topline-tag">{generation}</span>
              <span>
                {hardware.display.width}×{hardware.display.height} · {hardware.display.indexedColors} COLORS
              </span>
            </div>
            <div className="kh-topline-right">
              <span className={`kh-runtime-pill ${state}`}>
                <i aria-hidden="true" />
                {state === 'running' ? `PLAYING · ${activeCartridge.title.toUpperCase()}` : state.toUpperCase()}
              </span>
            </div>
          </div>

          <div
            ref={attachStageRef}
            className={`kh-stage kaplay-host-stage family-${hardware.family}${
              gameOnly ? ' kh-game-mode' : ` kh-mode-${shellMode === '2.5d' ? '25d' : shellMode}`
            }${isDragging3d ? ' is-dragging' : ''}`}
            style={stageStyle}
            onPointerDown={onStagePointerDown}
            onPointerMove={onStagePointerMove}
            onPointerUp={onStagePointerUp}
            onPointerCancel={onStagePointerUp}
          >
            <div className="kh-stage-hud kh-stage-hud-tl" aria-hidden="true">
              <span>DISPLAY // {(activePalette?.name ?? 'INDEXED').toUpperCase()}</span>
              <span>SHELL // {(activeShell?.name ?? 'STUDIO').toUpperCase()}</span>
            </div>
            <div className="kh-stage-hud kh-stage-hud-tr" aria-hidden="true">
              <span>
                {isWebGL3D
                  ? 'WEBGL2 3D // 360° ORBIT'
                  : isTilted25D
                    ? `2.5D ANGLE // X ${tiltRx}° · Y ${tiltRy}°`
                    : '2D CONSOLE // FLAT'}
              </span>
              <span>
                {isWebGL3D
                  ? 'DRAG TO ORBIT · CLICK 3D BUTTONS'
                  : isTilted25D
                    ? 'DRAG STAGE TO TILT'
                    : 'SWITCH 2.5D OR 3D BELOW'}
              </span>
            </div>

            {isWebGL3D && stageEl && (
              <Slopboy3DStage
                stageEl={stageEl}
                deviceProfile={to3DDeviceProfile(hardware.id)}
                gameTitle={activeCartridge.title}
                screenCanvasSelector=".kh-display canvas"
                onButtonInput={handle3DButton}
              />
            )}

            <div className="kh-3d-rig">
              {hardware.family === 'folding-slab' ? (
                <div className="kh-fold-console">
                  <div className="kh-fold-lid">
                    {renderShellDepth(FOLD_LID_DEPTH_LAYERS)}
                    <div className="kh-shell-specular" aria-hidden="true" />
                    <div className="kh-fold-lid-header">
                      <span className="kh-fold-bumper" aria-hidden="true" />
                      <div className="kh-logo-lockup">
                        <strong>SLOPBOY <em>FOLD SP</em></strong>
                      </div>
                      <div className="kh-power-cluster">
                        <span className="kh-power-label">PWR</span>
                        <span className={`kh-led${state === 'running' ? ' on' : ''}`} />
                      </div>
                    </div>
                    {screenBlock}
                  </div>

                  <div className="kh-fold-hinge" aria-hidden="true">
                    <span className="kh-hinge-cap" />
                    <span className="kh-hinge-bar">
                      <i className="kh-hinge-groove" />
                      <span>SP HINGE · 32C</span>
                      <i className="kh-hinge-groove" />
                    </span>
                    <span className="kh-hinge-cap" />
                  </div>

                  <div className="kh-fold-base">
                    {renderShellDepth()}
                    <div className="kh-shell-specular" aria-hidden="true" />
                    <div className="kh-fold-speaker-row">{speakerDots}</div>
                    <div className="kh-controls kh-controls-fold">
                      {dpadBlock}
                      {facepadBlock}
                    </div>
                    <div className="kh-fold-bottom">{systemButtonsBlock}</div>
                    <div className="kh-shell-footer" aria-hidden="true">
                      <span>CLAMSHELL 32C</span>
                      <span>SERIAL // {activeCartridge.serial}</span>
                    </div>
                  </div>
                </div>
              ) : hardware.family === 'wide-slab' ? (
                <div className="kh-hardware-body kh-wide-body">
                  {renderShellDepth()}
                  <div className="kh-shell-specular" aria-hidden="true" />
                  <div className="kh-shoulder-row" aria-hidden="true">
                    <span className="kh-shoulder-bumper">L</span>
                    <div key={`insert-${insertEpoch}`} className="kh-cartridge-slot kh-wide-slot">
                      <span className="kh-slot-grip" />
                      <span className="kh-slot-label">CART · {activeCartridge.id.toUpperCase()}</span>
                      <span className="kh-slot-grip" />
                    </div>
                    <span className="kh-shoulder-bumper">R</span>
                  </div>

                  <div className="kh-wide-deck">
                    <div className="kh-wide-wing kh-wide-left">
                      {dpadBlock}
                      {systemButtonsBlock}
                    </div>

                    <div className="kh-wide-center">
                      <div className="kh-shell-logo">
                        <div className="kh-logo-lockup">
                          <strong>SLOPBOY <em>2000 WIDE</em></strong>
                        </div>
                        <div className="kh-power-cluster">
                          <span className="kh-power-label">PWR</span>
                          <span className={`kh-led${state === 'running' ? ' on' : ''}`} />
                        </div>
                      </div>
                      {screenBlock}
                    </div>

                    <div className="kh-wide-wing kh-wide-right">
                      {facepadBlock}
                      {speakerDots}
                    </div>
                  </div>

                  <div className="kh-shell-footer" aria-hidden="true">
                    <span>WIDESCREEN 3:2 · 16C</span>
                    <span>SERIAL // {activeCartridge.serial}</span>
                  </div>
                </div>
              ) : (
                <div className={`kh-hardware-body${hardware.family === 'compact-slab' ? ' kh-pocket-body' : ''}`}>
                  {renderShellDepth()}
                  <div className="kh-shell-specular" aria-hidden="true" />
                  <div key={`insert-${insertEpoch}`} className="kh-cartridge-entrant" aria-hidden="true">
                    <span>{activeCartridge.title.toUpperCase()}</span>
                    <small>{deviceLabel.toUpperCase()}</small>
                  </div>
                  <div className="kh-cartridge-slot" aria-hidden="true">
                    <span className="kh-slot-grip" />
                    <span className="kh-slot-label">CART · {activeCartridge.id.toUpperCase()}</span>
                    <span className="kh-slot-grip" />
                  </div>

                  <div className="kh-shell-logo">
                    <div className="kh-logo-lockup">
                      <strong>
                        SLOPBOY <em>{hardware.family === 'compact-slab' ? 'POCKET' : '1000'}</em>
                      </strong>
                      <span className="kh-model-sub">
                        {hardware.family === 'compact-slab' ? 'PALMTOP 16C' : 'POCKET SYSTEM'}
                      </span>
                    </div>
                    <div className="kh-power-cluster">
                      <span className="kh-power-label">PWR</span>
                      <span className={`kh-led${state === 'running' ? ' on' : ''}`} />
                    </div>
                  </div>

                  {screenBlock}

                  <div className="kh-controls">
                    {dpadBlock}
                    {facepadBlock}
                  </div>

                  <div className="kh-bottom-controls">
                    {systemButtonsBlock}
                    {speakerSlits}
                  </div>

                  <div className="kh-shell-footer" aria-hidden="true">
                    <span>{hardware.family === 'compact-slab' ? 'SQUARE 1:1 · 16C' : 'REV 2.0-PREVIEW'}</span>
                    <span>SERIAL // {activeCartridge.serial}</span>
                  </div>
                </div>
              )}
            </div>

            {gameOnly && (
              <div className="kh-game-touch" aria-label="Touch controls">
                <div className="kh-dpad">
                  {DPAD_BUTTONS.map(({ name, label, className }) => renderControlBtn(name, className, label))}
                  <span className="kh-dpad-pivot" aria-hidden="true" />
                </div>
                <div className="kh-facepad">
                  {renderControlBtn('B', 'kh-b', 'B button')}
                  {renderControlBtn('A', 'kh-a', 'A button')}
                  {renderControlBtn('START', 'kh-system', 'Start')}
                </div>
              </div>
            )}
          </div>

          <div className="kh-controlbar">
            <button
              type="button"
              className={!gameOnly && shellMode === '2d' ? 'is-active' : ''}
              aria-pressed={!gameOnly && shellMode === '2d'}
              onClick={() => selectShellMode('2d')}
            >
              ▣ 2D Console
            </button>
            <button
              type="button"
              className={!gameOnly && shellMode === '2.5d' ? 'is-active' : ''}
              aria-pressed={!gameOnly && shellMode === '2.5d'}
              onClick={() => selectShellMode('2.5d')}
            >
              ◧ 2.5D view
            </button>
            <button
              type="button"
              className={!gameOnly && shellMode === '3d' ? 'is-active' : ''}
              aria-pressed={!gameOnly && shellMode === '3d'}
              data-testid="kaplay-toggle-3d"
              onClick={() => selectShellMode('3d')}
            >
              ◇ 3D view
            </button>
            <button
              type="button"
              className={gameOnly ? 'is-active' : ''}
              aria-pressed={gameOnly}
              onClick={() => setGameOnly(g => !g)}
            >
              ▤ Game only
            </button>
            <button type="button" className={fullscreen ? 'is-active' : ''} onClick={() => void toggleFullscreen()}>
              {fullscreen ? '↙ Exit fullscreen' : '⛶ Fullscreen'}
            </button>
            <button type="button" onClick={togglePause}>
              {state === 'paused' ? '▶ Resume' : '⏸ Pause'}
            </button>
            <button type="button" onClick={restart}>↻ Restart</button>
            <button type="button" onClick={() => setMuted(prev => !prev)}>
              {muted ? '🔇 Unmute' : '🔊 Mute'}
            </button>
          </div>

          <div className="kh-footnote" aria-label="Control mapping summary">
            <span><kbd>WASD</kbd> / <kbd>Arrows</kbd> Move</span>
            <span><kbd>Z</kbd> / <kbd>Space</kbd> = A</span>
            <span><kbd>X</kbd> / <kbd>Shift</kbd> = B</span>
            <span><kbd>Enter</kbd> = Start</span>
          </div>
        </section>

        <aside className="kh-sidebar" aria-label="Hardware studio settings">
          {/* Live Compositor stays above the fold in the sidebar so Chromium never throttles WebGL */}
          <div className="kh-panel kh-compositor-panel">
            <div className="kh-panel-head">
              <h2>Live Engine Compositor</h2>
              <span data-testid="kaplay-host-state">{state}</span>
            </div>
            <div className="kh-compositor-row">
              <div
                ref={sandbox}
                className="kh-sandbox kaplay-host-sandbox"
                style={{ width: `${hardware.display.width}px`, height: `${hardware.display.height}px` }}
                aria-label="Live raw engine renderer, diagnostic only"
              />
              <dl className="kh-mini-metrics">
                <div><dt>Frames</dt><dd data-testid="kaplay-host-frames">{frames}</dd></div>
                <div><dt>FPS</dt><dd data-testid="kaplay-host-fps">{presentFps || '—'}</dd></div>
                <div><dt>SFX</dt><dd>{diagnostics?.audioSfx ?? 0}</dd></div>
                <div><dt>Capture</dt><dd>{diagnostics?.averageCaptureMs.toFixed(1) ?? '—'} ms</dd></div>
              </dl>
            </div>
            {error && <p role="alert" className="kh-error">{error}</p>}
          </div>

          <div className="kh-panel">
            <div className="kh-panel-head">
              <h2>Cartridge</h2>
              <span>{VETTED_CARTRIDGES.length} playable</span>
            </div>
            <div className="kh-cart-list">
              {VETTED_CARTRIDGES.map(cart => {
                const prof = getV2HardwareProfile(cart.deviceProfile);
                const spec = getV2DeviceShowcase(cart.deviceProfile);
                const active = cart.id === cartridgeId;
                return (
                  <button
                    key={cart.id}
                    type="button"
                    className={`kh-cart-item${active ? ' is-active' : ''}`}
                    onClick={() => switchCartridge(cart.id)}
                  >
                    <strong>{cart.title}</strong>
                    <small>
                      {spec?.name ?? cart.deviceProfile} · {prof?.display.indexedColors ?? 4}C
                    </small>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="kh-panel">
            <div className="kh-panel-head">
              <h2>Shell Finish</h2>
              <span>{activeShell?.name ?? 'Default'}</span>
            </div>
            <div className="kh-swatches" role="group" aria-label="Shell finish">
              {deviceShells.map(sh => (
                <button
                  key={sh.id}
                  type="button"
                  title={sh.name}
                  aria-label={sh.name}
                  aria-pressed={activeShell?.id === sh.id}
                  className={`kh-swatch${activeShell?.id === sh.id ? ' is-active' : ''}`}
                  style={{ '--sw-base': sh.base, '--sw-btn': sh.button } as CSSProperties}
                  onClick={() => setShellId(sh.id)}
                >
                  <i />
                </button>
              ))}
            </div>
          </div>

          <div className="kh-panel">
            <div className="kh-panel-head">
              <h2>Indexed Palette</h2>
              <span>{activePalette?.name ?? 'Default'}</span>
            </div>
            <div className="kh-palette-pills">
              {devicePalettes.map(pal => (
                <button
                  key={pal.id}
                  type="button"
                  className={`kh-pill${activePalette?.id === pal.id ? ' is-active' : ''}`}
                  onClick={() => setPaletteId(pal.id)}
                >
                  {pal.name}
                </button>
              ))}
            </div>
            {activePalette && (
              <div className="kh-palette-bar" aria-label="Active palette swatches">
                {activePalette.colors.map((hex, i) => (
                  <span key={`${activePalette.id}-${i}`} style={{ backgroundColor: hex }} title={hex} />
                ))}
              </div>
            )}
          </div>

          {shellMode === '2.5d' && !gameOnly && (
            <div className="kh-panel">
              <div className="kh-panel-head">
                <h2>2.5D Hardware Angle</h2>
                <span>Drag or slide</span>
              </div>
              <div className="kh-angle-presets">
                {ANGLE_PRESETS.map(p => (
                  <button
                    key={p.id}
                    type="button"
                    className={`kh-pill${tiltRx === p.rx && tiltRy === p.ry ? ' is-active' : ''}`}
                    onClick={() => { setTiltRx(p.rx); setTiltRy(p.ry); }}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <div className="kh-sliders">
                <label>
                  <span>Rotate Y (Left / Right) <strong>{tiltRy}°</strong></span>
                  <input
                    type="range"
                    min={-42}
                    max={42}
                    value={tiltRy}
                    onChange={e => setTiltRy(Number(e.target.value))}
                  />
                </label>
                <label>
                  <span>Tilt X (Up / Down) <strong>{tiltRx}°</strong></span>
                  <input
                    type="range"
                    min={-28}
                    max={28}
                    value={tiltRx}
                    onChange={e => setTiltRx(Number(e.target.value))}
                  />
                </label>
                {hardware.family === 'folding-slab' && (
                  <label>
                    <span>Clamshell Hinge Open <strong>{lidAngle}°</strong></span>
                    <input
                      type="range"
                      min={0}
                      max={34}
                      value={lidAngle}
                      onChange={e => setLidAngle(Number(e.target.value))}
                    />
                  </label>
                )}
              </div>
            </div>
          )}

          <div className="kh-specs">
            <div><span>DEVICE</span><strong>{deviceLabel}</strong></div>
            <div><span>DISPLAY</span><strong>{hardware.display.width} × {hardware.display.height}</strong></div>
            <div><span>COLORS</span><strong>{hardware.display.indexedColors} indexed</strong></div>
            <div><span>ENGINE</span><strong>KAPLAY</strong></div>
          </div>
        </aside>
      </div>
    </main>
  );
}
