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
  const [muted, setMuted] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [mobileSettingsOpen, setMobileSettingsOpen] = useState(false);
  const [quickGames, setQuickGames] = useState<{ id: string; title: string; genre: string; href: string }[]>([]);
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
      '--v2-shell-edge': s?.shadow ?? '#c6c0a2',
      '--v2-bezel': s?.ink ?? '#354947',
      '--v2-shell-text': s?.ink ?? '#293e39',
      '--v2-accent': s?.accent ?? '#cf6756',
      '--v2-lcd-0': p?.colors[0] ?? '#d8eab0',
      '--v2-lcd-3': p?.colors[p.colors.length - 1] ?? '#1a3826',
    } as CSSProperties;
  }, [activeShell, activePalette]);

  const settingsContent = (
    <div className="v2-panel-stack">
      <div className="v2-panel-section">
        <div className="v2-panel-head">
          <h3>Shell finish</h3>
          <span>{activeShell?.name ?? 'Default'}</span>
        </div>
        <div className="v2-swatches">
          {shells.map(s => (
            <button
              key={s.id}
              type="button"
              className={'v2-swatch' + (s.id === activeShell?.id ? ' is-active' : '')}
              aria-pressed={s.id === activeShell?.id}
              onClick={() => setShellId(s.id)}
            >
              <span className="v2-swatch-chip" style={{ background: s.base, borderColor: s.shadow }} />
              <span>{s.name}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="v2-panel-section">
        <div className="v2-panel-head">
          <h3>Display palette</h3>
          <span>{activePalette?.name ?? 'Default'}</span>
        </div>
        <div className="v2-swatches">
          {palettes.map(p => (
            <button
              key={p.id}
              type="button"
              className={'v2-swatch' + (p.id === activePalette?.id ? ' is-active' : '')}
              aria-pressed={p.id === activePalette?.id}
              onClick={() => setPaletteId(p.id)}
            >
              <span
                className="v2-swatch-chip"
                style={{
                  background: `linear-gradient(135deg, ${p.colors[0]} 0%, ${p.colors[Math.min(2, p.colors.length - 1)]} 55%, ${p.colors[p.colors.length - 1]} 100%)`,
                }}
              />
              <span>{p.name}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="v2-panel-section">
        <div className="v2-panel-head">
          <h3>Audio</h3>
          <span>{muted ? 'Muted' : 'On'}</span>
        </div>
        <Button size="sm" variant="secondary" className="sb-control" onPress={() => setMuted(m => !m)}>
          {muted ? 'Unmute sound' : 'Mute sound'}
        </Button>
      </div>
    </div>
  );

  return (
    <main className={'v2-player-page ' + theme} data-v2-theme={theme}>
      <section className="v2-player-head" aria-label="Active cartridge">
        <div className="v2-session-id">
          <strong>{game.title}</strong>
          <span>
            {game.genre} · {deviceName} · KAPLAY
          </span>
        </div>
        <div className="v2-player-actions">
          <Button
            size="sm"
            variant="secondary"
            className="sb-control v2-change-game"
            onPress={() => setLibraryOpen(true)}
          >
            Change cartridge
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
                  <div className="v2-display">
                    <canvas
                      className="v2-raw-frame"
                      width={hardware.display.width}
                      height={hardware.display.height}
                      ref={canvasRef}
                      role="img"
                      aria-label={game.title + ' game screen'}
                      style={{
                        aspectRatio: `${hardware.display.width} / ${hardware.display.height}`,
                      }}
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
                  <span>{deviceName.toUpperCase()} · {hardware.display.indexedColors} COLORS</span>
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

        <aside className="v2-panel" aria-label="Handheld customization">
          {settingsContent}
        </aside>
      </div>

      {/* Hidden isolated opaque-origin sandbox host for KAPLAY execution */}
      <div
        ref={sandboxRef}
        aria-hidden="true"
        style={{
          position: 'fixed',
          width: 1,
          height: 1,
          overflow: 'hidden',
          opacity: 0,
          pointerEvents: 'none',
          left: -9999,
          top: -9999,
        }}
      />

      <Drawer.Backdrop isOpen={libraryOpen} onOpenChange={setLibraryOpen} variant="blur">
        <Drawer.Content placement="right" className="v2-quick-library-drawer">
          <Drawer.Dialog>
            <Drawer.CloseTrigger />
            <Drawer.Header>
              <Drawer.Heading>Switch cartridge</Drawer.Heading>
            </Drawer.Header>
            <Drawer.Body>
              <div className="v2-quick-list">
                {quickGames.map((item, idx) => (
                  <Link
                    key={item.id}
                    href={item.href}
                    className={'v2-quick-cartridge' + (item.id === game.gameId ? ' is-current' : '')}
                    onClick={() => setLibraryOpen(false)}
                  >
                    <V2CartridgeArt id={item.id} title={item.title} genre={item.genre} index={idx} compact />
                    <div>
                      <strong>{item.title}</strong>
                      <span>{item.genre}</span>
                    </div>
                  </Link>
                ))}
              </div>
            </Drawer.Body>
          </Drawer.Dialog>
        </Drawer.Content>
      </Drawer.Backdrop>

      <Drawer.Backdrop isOpen={mobileSettingsOpen} onOpenChange={setMobileSettingsOpen} variant="blur">
        <Drawer.Content placement="bottom">
          <Drawer.Dialog>
            <Drawer.CloseTrigger />
            <Drawer.Header>
              <Drawer.Heading>Handheld settings</Drawer.Heading>
            </Drawer.Header>
            <Drawer.Body>{settingsContent}</Drawer.Body>
          </Drawer.Dialog>
        </Drawer.Content>
      </Drawer.Backdrop>
    </main>
  );
}
