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
import { Button, Drawer } from '@heroui/react';
import {
  V2_DEVICE_1000,
  getV2DefaultPalette,
  getV2DeviceShowcase,
  getV2HardwareProfile,
} from '@slopboy/hardware/v2';
import { rasterizeFrame } from '@slopboy/runtime/protocol';
import { HostSession, type HostAudioTone, type InputName } from '@slopboy/runtime/host-api';
import {
  createSlopboySoundEngine,
  type HostSfxRequest,
  type SlopboySoundEngine,
} from '@slopboy/runtime/sound-bank';
import { KaplayEngineAdapter } from '@slopboy/runtime/kaplay-adapter';
import { browserSaveDriver } from '@slopboy/runtime/save-store';
import { useV2Theme } from './V2AppShell';
import { makeCartridgeAppearance } from './cartridge-cover';
import V2CartridgeArt from './V2CartridgeArt';
import { trackBrowserLaunch, trackBrowserPlaytime } from './library-history';
import { saveCapturedThumbnail } from './library-ratings';
import { getDeviceMeta } from './library-devices';
import { BUNDLED_KAPLAY_GAMES, type BundledKaplayGame } from './bundled-kaplay-games';
import './v2-player.css';

const KEY_MAP: Record<string, InputName> = {
  ArrowUp: 'UP',
  ArrowDown: 'DOWN',
  ArrowLeft: 'LEFT',
  ArrowRight: 'RIGHT',
  KeyW: 'UP',
  KeyS: 'DOWN',
  KeyA: 'LEFT',
  KeyD: 'RIGHT',
  KeyZ: 'A',
  KeyJ: 'A',
  Space: 'A',
  KeyX: 'B',
  KeyK: 'B',
  ShiftLeft: 'B',
  Enter: 'START',
  Backspace: 'SELECT',
};

const CYCLE_BUTTONS: ReadonlyArray<{ name: InputName; label: string; className: string }> = [
  { name: 'UP', label: 'Up', className: 'north' },
  { name: 'LEFT', label: 'Left', className: 'west' },
  { name: 'RIGHT', label: 'Right', className: 'east' },
  { name: 'DOWN', label: 'Down', className: 'south' },
];

function isTextTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    Boolean(target.closest('input,textarea,select,[contenteditable="true"]'))
  );
}

function samplePaletteColors(colors: readonly string[], maxBars = 6): readonly string[] {
  if (colors.length <= maxBars) return colors;
  return Array.from({ length: maxBars }, (_, i) => {
    const idx = Math.round((i * (colors.length - 1)) / (maxBars - 1));
    return colors[idx] ?? colors[0];
  });
}

/**
 * Canonical `/play/[gameId]` player for KAPLAY cartridges.
 * Renders inside the exact same V2DevicePlayer chrome, layout, controls, and
 * PlayerStageEnhancer (2D / 2.5D / 3D WebGL2) as classic Slopboy cartridges —
 * zero lab UI.
 */
export default function V2KaplayDevicePlayer({ game }: { game: BundledKaplayGame }) {
  const { theme } = useV2Theme();
  const hardware = useMemo(
    () => getV2HardwareProfile(game.primaryDevice) ?? V2_DEVICE_1000,
    [game.primaryDevice],
  );
  const showcase = useMemo(() => getV2DeviceShowcase(hardware.id), [hardware.id]);
  const deviceMeta = useMemo(() => getDeviceMeta(game.primaryDevice), [game.primaryDevice]);
  const deviceName = showcase?.name ?? deviceMeta.name;
  const shells = useMemo(() => showcase?.shells ?? [], [showcase]);
  const palettes = useMemo(() => showcase?.palettes ?? [], [showcase]);

  const [shellId, setShellId] = useState(
    () => showcase?.defaultShellId ?? showcase?.shells[0]?.id ?? 'bone',
  );
  const [paletteId, setPaletteId] = useState(
    () => showcase?.defaultPaletteId ?? showcase?.palettes[0]?.id ?? 'moss',
  );
  const [status, setStatus] = useState<'loading' | 'booting' | 'running' | 'error'>('loading');
  const [reason, setReason] = useState('');
  const [bootComplete, setBootComplete] = useState(false);
  const [epoch, setEpoch] = useState(0);
  const [mode, setMode] = useState<'console' | 'game'>('console');
  const [fullscreen, setFullscreen] = useState(false);
  const [compact, setCompact] = useState(false);
  const [muted, setMuted] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [mobileSettingsOpen, setMobileSettingsOpen] = useState(false);
  const [quickGames, setQuickGames] = useState<
    { id: string; title: string; genre: string; deviceLabel: string; href: string }[]
  >([]);
  const [keyHeld, setKeyHeld] = useState<ReadonlyArray<InputName>>([]);

  const shellRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sandboxRef = useRef<HTMLDivElement>(null);
  const sessionRef = useRef<HostSession | null>(null);
  const soundRef = useRef<SlopboySoundEngine | null>(null);
  const mutedRef = useRef(false);
  const heldRef = useRef(new Set<InputName>());
  const lastFrameRef = useRef<Uint8Array | null>(null);
  const hardwareRef = useRef(hardware);

  const activeShell = useMemo(
    () => shells.find(s => s.id === shellId) ?? shells[0],
    [shells, shellId],
  );
  const activePalette = useMemo(
    () => palettes.find(p => p.id === paletteId) ?? palettes[0],
    [palettes, paletteId],
  );
  const paletteColorsRef = useRef<readonly string[]>(
    activePalette?.colors ?? getV2DefaultPalette(hardware.id),
  );

  const cartridgeAppearance = useMemo(
    () => makeCartridgeAppearance(game.gameId),
    [game.gameId],
  );

  const paint = useCallback((pixels: Uint8Array) => {
    const el = canvasRef.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    const { width, height } = hardwareRef.current.display;
    const colors = paletteColorsRef.current;
    ctx.imageSmoothingEnabled = false;
    ctx.putImageData(rasterizeFrame(pixels, width, height, colors), 0, 0);
  }, []);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 1023px)');
    const sync = () => {
      setCompact(media.matches);
      if (!media.matches) setMobileSettingsOpen(false);
    };
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    hardwareRef.current = hardware;
    paletteColorsRef.current = activePalette?.colors ?? getV2DefaultPalette(hardware.id);
    if (lastFrameRef.current) paint(lastFrameRef.current);
  }, [activePalette, hardware, paint]);

  useEffect(() => {
    mutedRef.current = muted;
    sessionRef.current?.setMuted(muted);
  }, [muted]);

  useEffect(() => {
    const onFs = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  useEffect(() => {
    if (!libraryOpen) return;
    const controller = new AbortController();
    const bundledEntries = BUNDLED_KAPLAY_GAMES.map(b => ({
      id: b.gameId,
      title: b.title,
      genre: b.genre,
      deviceLabel: getDeviceMeta(b.primaryDevice).name,
      href: b.playHref,
    }));
    fetch('/api/games?limit=24', { cache: 'no-store', signal: controller.signal })
      .then(async res => {
        if (!res.ok) throw Error();
        return (await res.json()) as { games: { id: string; title: string; genre: string }[] };
      })
      .then(data => {
        const dbEntries = data.games.map(item => ({
          id: item.id,
          title: item.title,
          genre: item.genre,
          deviceLabel: 'Slopboy 1000',
          href: '/play/' + item.id,
        }));
        setQuickGames([...dbEntries, ...bundledEntries]);
      })
      .catch(() => {
        if (!controller.signal.aborted) setQuickGames(bundledEntries);
      });
    return () => controller.abort();
  }, [libraryOpen]);

  const ensureSoundEngine = useCallback((): SlopboySoundEngine | null => {
    if (typeof window === 'undefined') return null;
    if (!soundRef.current) {
      soundRef.current = createSlopboySoundEngine();
    }
    return soundRef.current;
  }, []);

  const playHostTone = useCallback(
    (tone: HostAudioTone) => {
      if (mutedRef.current) return;
      ensureSoundEngine()?.playTone(tone);
    },
    [ensureSoundEngine],
  );

  const playHostSfx = useCallback(
    (sfx: HostSfxRequest) => {
      if (mutedRef.current) return;
      ensureSoundEngine()?.playSfx(sfx);
    },
    [ensureSoundEngine],
  );

  useEffect(() => {
    const target = sandboxRef.current;
    const heldSet = heldRef.current;
    if (!target) return;
    let live = true;
    let lastTick = Date.now();
    let playtimeTimer: number | null = null;
    let bootTimer: number | null = null;
    lastFrameRef.current = null;

    const capturePalette = getV2DefaultPalette(hardware.id);
    const adapter = new KaplayEngineAdapter({
      container: target,
      sandboxUrl: game.sandboxUrl,
      palette: capturePalette,
      onDiagnostics: metric => {
        if (!live) return;
        if (metric.framesDelivered === 25 && canvasRef.current) {
          try {
            saveCapturedThumbnail(game.gameId, canvasRef.current.toDataURL('image/png'));
          } catch {
            // Ignore canvas capture errors
          }
        }
      },
    });

    const host = new HostSession({
      gameId: game.gameId,
      revisionId: game.revisionId,
      hardware,
      adapter,
      saveDriver: browserSaveDriver,
      muted: mutedRef.current,
      onFrame: pixels => {
        lastFrameRef.current = new Uint8Array(pixels);
        paint(pixels);
      },
      onTone: playHostTone,
      onSfx: playHostSfx,
      onStateChange: next => {
        if (!live) return;
        if (next === 'running') {
          setStatus('running');
          setReason('');
          if (bootTimer !== null) window.clearTimeout(bootTimer);
          bootTimer = window.setTimeout(() => {
            if (live) setBootComplete(true);
          }, 320);
        } else if (next === 'initializing' || next === 'ready') {
          setStatus('booting');
        } else if (next === 'error') {
          setStatus('error');
        } else {
          setStatus('loading');
        }
      },
      onError: e => {
        if (!live) return;
        setStatus('error');
        setReason(e.message);
      },
    });

    sessionRef.current = host;
    void (async () => {
      try {
        await host.init();
        if (!live) return;
        await host.start();
        if (!live) return;
        trackBrowserLaunch(game.gameId);
        lastTick = Date.now();
        playtimeTimer = window.setInterval(() => {
          const now = Date.now();
          const elapsed = now - lastTick;
          lastTick = now;
          if (document.visibilityState === 'visible' && host.state === 'running') {
            trackBrowserPlaytime(game.gameId, elapsed);
          }
        }, 10_000);
      } catch (e) {
        if (live) {
          setStatus('error');
          setReason(String(e));
        }
      }
    })();

    return () => {
      live = false;
      if (playtimeTimer !== null) window.clearInterval(playtimeTimer);
      if (bootTimer !== null) window.clearTimeout(bootTimer);
      const elapsed = Date.now() - lastTick;
      if (elapsed > 500 && document.visibilityState === 'visible') {
        trackBrowserPlaytime(game.gameId, elapsed);
      }
      heldSet.clear();
      sessionRef.current = null;
      void host.dispose();
    };
  }, [game.gameId, game.revisionId, game.sandboxUrl, hardware, paint, playHostSfx, playHostTone, epoch]);

  const syncButtons = useCallback(() => {
    const list = [...heldRef.current];
    sessionRef.current?.setButtons(list);
    setKeyHeld(list);
  }, []);

  const press = useCallback(
    (name: InputName) => {
      heldRef.current.add(name);
      syncButtons();
    },
    [syncButtons],
  );

  const release = useCallback(
    (name: InputName) => {
      heldRef.current.delete(name);
      syncButtons();
    },
    [syncButtons],
  );

  useEffect(() => {
    const onDown = (event: KeyboardEvent) => {
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || isTextTarget(event.target)) return;
      const key = KEY_MAP[event.code];
      if (key) {
        event.preventDefault();
        press(key);
      }
    };
    const onUp = (event: KeyboardEvent) => {
      const key = KEY_MAP[event.code];
      if (key) release(key);
    };
    const onBlur = () => {
      heldRef.current.clear();
      syncButtons();
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [press, release, syncButtons]);

  const onButtonDown = (name: InputName) => (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    press(name);
  };

  const onButtonUp = (name: InputName) => (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    release(name);
  };

  const renderButton = (name: InputName, className: string, label: string) => (
    <button
      key={name}
      type="button"
      className={'v2-button ' + className + (keyHeld.includes(name) ? ' held' : '')}
      aria-label={label}
      onPointerDown={onButtonDown(name)}
      onPointerUp={onButtonUp(name)}
      onPointerCancel={onButtonUp(name)}
    />
  );

  const fullscreenClick = () => {
    const el = shellRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void el.requestFullscreen?.();
    }
  };

  const restart = () => {
    setBootComplete(false);
    setStatus('loading');
    setReason('');
    setEpoch(e => e + 1);
  };

  const shellStyle = useMemo<CSSProperties>(() => {
    const s = activeShell;
    const p = activePalette;
    return {
      '--v2-shell': s?.base ?? '#e7e2c8',
      '--v2-shadow': s?.shadow ?? '#c6c0a2',
      '--v2-ink': s?.ink ?? '#293e39',
      '--v2-face': s?.accent ?? '#cf6756',
      '--v2-lcd-bg': p?.colors[0] ?? '#d8eab0',
      '--v2-lcd-ink': p?.colors[p.colors.length - 1] ?? '#1a3826',
    } as CSSProperties;
  }, [activeShell, activePalette]);

  const swatchCols = Math.min(Math.max(shells.length, 1), 4);
  const paletteCols = Math.min(Math.max(palettes.length, 1), 4);

  const settingsPanel = (
    <aside className="v2-side" aria-label="Handheld customization">
      <div className="v2-side-intro">
        <span className="v2-kicker">DEVICE APPEARANCE / YOUR SETTINGS</span>
        <h1>
          Make it <em>yours.</em>
        </h1>
        <p>
          Customize your {deviceName} shell and palette without interrupting the game. Open your library to insert
          another cartridge.
        </p>
      </div>

      <div className="v2-option">
        <div className="v2-option-header">
          <h2>
            Shell finish <small>Cosmetic only</small>
          </h2>
          <strong className="v2-active-choice">{activeShell?.name ?? 'Default'}</strong>
        </div>
        <div
          className="v2-swatches"
          style={{ gridTemplateColumns: `repeat(${swatchCols}, minmax(0, 1fr))` }}
        >
          {shells.map(s => (
            <button
              key={s.id}
              type="button"
              className={'v2-swatch' + (s.id === activeShell?.id ? ' selected' : '')}
              style={
                {
                  background: s.base,
                  '--swatch-base': s.base,
                  '--swatch-shadow': s.shadow,
                  '--swatch-button': s.accent,
                  '--swatch-ink': s.ink,
                } as CSSProperties
              }
              title={s.name}
              aria-label={'Shell: ' + s.name}
              aria-pressed={s.id === activeShell?.id}
              onClick={() => setShellId(s.id)}
            >
              <span className="v2-swatch-chip" aria-hidden="true">
                <i className="v2-swatch-dot" />
              </span>
              <span className="v2-swatch-name">{s.name}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="v2-option">
        <div className="v2-option-header">
          <h2>
            Display palette <small>{hardware.display.indexedColors} indexed colors</small>
          </h2>
          <strong className="v2-active-choice">{activePalette?.name ?? 'Default'}</strong>
        </div>
        <div
          className="v2-palettes"
          style={{ gridTemplateColumns: `repeat(${paletteCols}, minmax(0, 1fr))` }}
        >
          {palettes.map(p => (
            <button
              key={p.id}
              type="button"
              className={p.id === activePalette?.id ? 'chosen' : ''}
              aria-pressed={p.id === activePalette?.id}
              onClick={() => setPaletteId(p.id)}
            >
              <span className="v2-palette-bars">
                {samplePaletteColors(p.colors).map((c, idx) => (
                  <i key={`${p.id}-${idx}-${c}`} style={{ background: c }} />
                ))}
              </span>
              <span className="v2-palette-title">{p.name}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="v2-option">
        <div className="v2-fx-heading v2-toggle">
          <div>
            <h2>
              Audio <small>{muted ? 'Muted' : 'Synthesizer active'}</small>
            </h2>
            <p>Toggle handheld speaker sound effects and chiptune audio.</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-label="Handheld audio"
            aria-checked={!muted}
            className={!muted ? 'enabled' : ''}
            onClick={() => setMuted(m => !m)}
          >
            <i />
          </button>
        </div>
      </div>

      <div className="v2-specs">
        <div>
          <span>LOGICAL DISPLAY</span>
          <strong>
            {hardware.display.width} × {hardware.display.height}
          </strong>
        </div>
        <div>
          <span>SCREEN COLORS</span>
          <strong>{hardware.display.indexedColors} indexed</strong>
        </div>
        <div>
          <span>ENGINE</span>
          <strong>KAPLAY sandbox</strong>
        </div>
        <div>
          <span>HANDHELD</span>
          <strong>{deviceName}</strong>
        </div>
      </div>
      <p className="v2-security">
        Vetted KAPLAY cartridge running inside an opaque-origin isolated sandbox. Local progress saves stay on your
        device.
      </p>
    </aside>
  );

  return (
    <main className="v2-player" data-v2-theme={theme}>
      <section className="v2-player-toolbar" aria-label="Current game controls">
        <div className="v2-session-id">
          <span className="v2-player-toolbar-kicker">
            CARTRIDGE INSERTED / {deviceName.toUpperCase()} · KAPLAY
          </span>
          <strong>{game.title}</strong>
        </div>
        <div className="v2-player-toolbar-actions">
          <Button
            size="sm"
            variant="secondary"
            className="sb-control sb-control-primary v2-change-game"
            aria-label="Open quick game library"
            onPress={() => {
              heldRef.current.clear();
              syncButtons();
              setLibraryOpen(true);
            }}
          >
            ↧ Change cartridge
          </Button>
          <Link href="/library" className="v2-full-library-link">
            Full library
          </Link>
          <Button
            size="sm"
            variant="secondary"
            className="sb-control v2-mobile-settings"
            onPress={() => {
              heldRef.current.clear();
              syncButtons();
              setMobileSettingsOpen(true);
            }}
            aria-label="Open device settings"
          >
            ⚙ Settings
          </Button>
        </div>
      </section>

      <div className="v2-player-grid">
        <section className="v2-device-section" aria-label="Interactive virtual handheld">
          <div className="v2-topline">
            <div className="v2-topline-left">
              <span className="v2-topline-tag">{deviceName.toUpperCase()}</span>
              <span>
                {hardware.display.width}×{hardware.display.height} · {hardware.display.indexedColors} COLORS
              </span>
            </div>
            <div className="v2-topline-right">
              <span className={'v2-runtime-pill ' + status}>
                <i aria-hidden="true" />
                {status === 'running' ? 'PLAYING · ' + game.title.toUpperCase() : status.toUpperCase()}
              </span>
            </div>
          </div>

          <div
            className={
              'v2-device-stage' +
              (mode === 'game' ? ' v2-game-mode' : '') +
              ' shell-' +
              shellId +
              ' preset-bypass'
            }
            ref={shellRef}
            style={shellStyle}
          >
            {/* Compositor-active isolated opaque-origin sandbox host for KAPLAY execution.
                Must stay inside the visible viewport with real dimensions and non-zero opacity
                so Chromium schedules WebGL requestAnimationFrame (and works in 2D, 2.5D, 3D,
                and Fullscreen modes without being hidden by .v2-3d-active .v2-hardware-body). */}
            <div
              ref={sandboxRef}
              aria-hidden="true"
              style={{
                position: 'absolute',
                right: 0,
                bottom: 0,
                width: hardware.display.width,
                height: hardware.display.height,
                overflow: 'hidden',
                opacity: 0.01,
                pointerEvents: 'none',
                zIndex: 0,
              }}
            />

            <div className="v2-stage-hud v2-stage-hud-tl" aria-hidden="true">
              <span>DISPLAY // {(activePalette?.name ?? 'DEFAULT').toUpperCase()}</span>
              <span>ENGINE // KAPLAY</span>
            </div>
            <div className="v2-stage-hud v2-stage-hud-tr" aria-hidden="true">
              <span>
                RES // {hardware.display.width}×{hardware.display.height}
              </span>
              <span>SHELL // {(activeShell?.name ?? 'DEFAULT').toUpperCase()}</span>
            </div>

            <div className="v2-hardware-body">
              <div
                key={'insert-' + epoch}
                className="v2-cartridge-entrant"
                aria-hidden="true"
                style={{ '--v2-cart': cartridgeAppearance.primary } as CSSProperties}
              >
                <span>{game.title.toUpperCase()}</span>
                <small>SLOPBOY / LOADING</small>
              </div>
              <div className="v2-cartridge-slot" aria-hidden="true">
                <span className="v2-slot-grip" />
                <span className="v2-slot-label">CART · {game.id.toUpperCase()}</span>
                <span className="v2-slot-grip" />
              </div>

              <div className="v2-shell-logo">
                <div className="v2-logo-lockup">
                  <strong>
                    SLOPBOY <em>{deviceName.replace(/^Slopboy\s*/i, '')}</em>
                  </strong>
                  <span className="v2-model-sub">POCKET SYSTEM</span>
                </div>
                <div className="v2-power-cluster">
                  <span className="v2-power-label">PWR</span>
                  <span className={'v2-led' + (status === 'running' ? ' on' : '')} />
                </div>
              </div>

              <div className="v2-screen-bezel">
                <div className="v2-bezel-top" aria-hidden="true">
                  <span className="v2-bezel-spec">
                    {hardware.display.width}×{hardware.display.height} · {hardware.display.indexedColors}C
                  </span>
                  <span className="v2-bezel-fx-tag">KAPLAY</span>
                </div>
                <div className="v2-display-well">
                  <div
                    className="v2-display"
                    style={{
                      aspectRatio: `${hardware.display.width} / ${hardware.display.height}`,
                    }}
                  >
                    <canvas
                      className="v2-raw-frame"
                      width={hardware.display.width}
                      height={hardware.display.height}
                      ref={canvasRef}
                      role="img"
                      aria-label={game.title + ' game screen'}
                    />
                    <div
                      className={
                        'v2-boot-screen' + (status === 'running' && bootComplete ? ' v2-boot-done' : '')
                      }
                      aria-hidden="true"
                    >
                      <strong>{deviceName.toUpperCase()}</strong>
                      <span>{status === 'running' ? 'READY / GAME LOADED' : 'CHECKING CARTRIDGE'}</span>
                      <i />
                    </div>
                  </div>
                </div>
                <div className="v2-screen-note">
                  <span className="v2-bezel-tick" aria-hidden="true" />
                  <span>
                    {deviceName.toUpperCase()} · {hardware.display.indexedColors} COLORS
                  </span>
                  <span className="v2-bezel-tick" aria-hidden="true" />
                </div>
              </div>

              <div className="v2-controls">
                <div className="v2-dpad-well">
                  <div className="v2-dpad">
                    {CYCLE_BUTTONS.map(({ name, label, className }) => renderButton(name, className, label))}
                    <span className="v2-dpad-pivot" aria-hidden="true" />
                  </div>
                  <span className="v2-control-caption" aria-hidden="true">
                    DIRECTIONAL
                  </span>
                </div>
                <div className="v2-facepad-well">
                  <div className="v2-facepad">
                    <div className="v2-face-unit">
                      {renderButton('B', 'v2-b', 'B button')}
                      <span className="v2-face-label" aria-hidden="true">
                        B
                      </span>
                    </div>
                    <div className="v2-face-unit">
                      {renderButton('A', 'v2-a', 'A button')}
                      <span className="v2-face-label" aria-hidden="true">
                        A
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="v2-bottom-controls">
                <div className="v2-system-cluster">
                  <div className="v2-system-unit">
                    {renderButton('SELECT', 'v2-system', 'Select')}
                    <span className="v2-system-label" aria-hidden="true">
                      SELECT
                    </span>
                  </div>
                  <div className="v2-system-unit">
                    {renderButton('START', 'v2-system', 'Start')}
                    <span className="v2-system-label" aria-hidden="true">
                      START
                    </span>
                  </div>
                </div>
                <div className="v2-speaker" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                </div>
              </div>

              <div className="v2-shell-footer" aria-hidden="true">
                <span>KAPLAY RUNTIME</span>
                <span>SERIAL // {game.serial}</span>
              </div>
            </div>

            {mode === 'game' && (
              <div className="v2-game-touch" aria-label="Touch controls">
                <div className="v2-dpad">
                  {CYCLE_BUTTONS.map(({ name, label, className }) => renderButton(name, className, label))}
                  <span className="v2-dpad-pivot" aria-hidden="true" />
                </div>
                <div className="v2-facepad">
                  {renderButton('B', 'v2-b', 'B button')}
                  {renderButton('A', 'v2-a', 'A button')}
                  {renderButton('START', 'v2-system', 'Start')}
                </div>
              </div>
            )}

            {status !== 'running' && (
              <div className="v2-status" role="status">
                {status === 'error'
                  ? 'Game stopped'
                  : status === 'loading'
                    ? 'Loading cartridge…'
                    : 'Starting isolated runtime…'}
                {reason && <span>{reason}</span>}
              </div>
            )}
          </div>

          <div className="v2-controlbar">
            <button
              type="button"
              className={mode === 'game' ? 'is-active' : ''}
              onClick={() => setMode(m => (m === 'game' ? 'console' : 'game'))}
            >
              {mode === 'game' ? '▣ Console view' : '▤ Game only'}
            </button>
            <button type="button" className={fullscreen ? 'is-active' : ''} onClick={fullscreenClick}>
              {fullscreen ? '↙ Exit fullscreen' : '⛶ Fullscreen'}
            </button>
            <button type="button" onClick={restart}>
              ↻ Restart
            </button>
          </div>

          <div className="v2-footnote" aria-label="Control mapping summary">
            <span>
              <kbd>WASD</kbd> / <kbd>Arrows</kbd> Move
            </span>
            <span>
              <kbd>Z</kbd> <kbd>J</kbd> <kbd>Space</kbd> = A
            </span>
            <span>
              <kbd>X</kbd> <kbd>K</kbd> <kbd>Shift</kbd> = B
            </span>
            <span>
              <kbd>Enter</kbd> Start · <kbd>Backspace</kbd> Select
            </span>
          </div>
        </section>

        {!compact && settingsPanel}
      </div>

      <Drawer>
        <Drawer.Backdrop isOpen={libraryOpen} onOpenChange={setLibraryOpen} variant="blur">
          <Drawer.Content placement="left">
            <Drawer.Dialog
              className={`v2-quick-library-drawer sb-v2-dialog sb-heroui-live ${theme}`}
              data-v2-theme={theme}
              aria-label="Change game from your library"
            >
              <Drawer.Header>
                <Drawer.Heading>Change cartridge</Drawer.Heading>
                <Drawer.CloseTrigger aria-label="Close quick game library">✕</Drawer.CloseTrigger>
              </Drawer.Header>
              <Drawer.Body>
                <p className="v2-quick-library-description">
                  Select a cartridge to insert into this Slopboy. Your current game remains running until you choose
                  another.
                </p>
                <div className="v2-quick-cartridge-list" role="list">
                  {quickGames.map((item, index) => (
                    <div role="listitem" key={item.id}>
                      <Link
                        href={item.href}
                        scroll={false}
                        className={'v2-quick-cartridge' + (item.id === game.gameId ? ' is-current' : '')}
                        aria-current={item.id === game.gameId ? 'page' : undefined}
                        onClick={event => {
                          if (item.id === game.gameId) event.preventDefault();
                          setLibraryOpen(false);
                        }}
                      >
                        <V2CartridgeArt id={item.id} title={item.title} emblem="◆" index={index} compact />
                        <span className="v2-quick-cartridge-copy">
                          <strong>{item.title}</strong>
                          <small>
                            {item.genre} · {item.deviceLabel}
                          </small>
                          <span>{item.id === game.gameId ? '● Currently inserted' : '↧ Insert cartridge'}</span>
                        </span>
                      </Link>
                    </div>
                  ))}
                </div>
                <Link className="v2-quick-library-all" href="/library">
                  Browse your full library ↗
                </Link>
              </Drawer.Body>
              <Drawer.Footer>
                <Button className="sb-control" variant="secondary" onPress={() => setLibraryOpen(false)}>
                  Continue playing
                </Button>
              </Drawer.Footer>
            </Drawer.Dialog>
          </Drawer.Content>
        </Drawer.Backdrop>
      </Drawer>

      {compact && (
        <Drawer>
          <Drawer.Backdrop isOpen={mobileSettingsOpen} onOpenChange={setMobileSettingsOpen} variant="blur">
            <Drawer.Content placement="right">
              <Drawer.Dialog
                className={`v2-mobile-drawer sb-v2-dialog sb-heroui-live ${theme}`}
                aria-label="Slopboy display and shell settings"
                data-v2-theme={theme}
              >
                <Drawer.Header>
                  <Drawer.Heading>Device settings</Drawer.Heading>
                  <Drawer.CloseTrigger aria-label="Close device settings">✕</Drawer.CloseTrigger>
                </Drawer.Header>
                <Drawer.Body>{settingsPanel}</Drawer.Body>
                <Drawer.Footer>
                  <Button className="sb-control" variant="secondary" onPress={() => setMobileSettingsOpen(false)}>
                    Done
                  </Button>
                </Drawer.Footer>
              </Drawer.Dialog>
            </Drawer.Content>
          </Drawer.Backdrop>
        </Drawer>
      )}
    </main>
  );
}
