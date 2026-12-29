'use client';

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { V2_DEVICE_1000, V2_LCD_PALETTES, type V2PaletteId } from '@slopboy/hardware/v2';
import { rasterizeFrame } from '@slopboy/runtime/protocol';
import { HostSession, type HostAudioTone, type InputName } from '@slopboy/runtime/host-api';
import { createSlopboySoundEngine, type HostSfxRequest, type SlopboySoundEngine } from '@slopboy/runtime/sound-bank';
import { KaplayEngineAdapter, type KaplayDiagnostics } from '@slopboy/runtime/kaplay-adapter';
import { browserSaveDriver } from '@slopboy/runtime/save-store';
import './kaplay-host.css';

// Exact immutable identifiers from the checked-in vetted example manifests.
// These are not public catalog entries and no untrusted source is accepted.
const VETTED_CARTRIDGES = [
  {
    id: 'gem-miner',
    title: 'Gem Miner',
    gameId: '39b1f7c2-9a4d-45e8-b8c1-6204d9c3a810',
    revisionId: 'c8d9e0f1-2345-4678-9012-345678abcdef',
    sandboxUrl: '/v2/kaplay-gem-miner.html',
  },
  {
    id: 'star-hopper',
    title: 'Star Hopper',
    gameId: '7a4e2c18-5f3b-4d90-a612-8b3d1e4f9c20',
    revisionId: 'd1e2f3a4-5678-49ab-8cde-0123456789ab',
    sandboxUrl: '/v2/kaplay-star-hopper.html',
  },
  {
    id: 'crypt-blade',
    title: 'Crypt Blade',
    gameId: 'b4c8e1f2-3a7d-4e91-9b52-8f60a1c3d401',
    revisionId: 'e9a2d5c8-6b14-4f3a-a87c-2d4e9b10f502',
    sandboxUrl: '/v2/kaplay-crypt-blade.html',
  },
  {
    id: 'sky-climber',
    title: 'Sky Climber',
    gameId: 'c7f3a9d1-8e25-4b6c-8a41-5e9d2c70b603',
    revisionId: 'f2b6d8e4-1c93-4a75-b619-3a8f4e21c704',
    sandboxUrl: '/v2/kaplay-sky-climber.html',
  },
] as const;

type CartridgeKey = (typeof VETTED_CARTRIDGES)[number]['id'];

const KEYS: Record<string, InputName> = {
  ArrowUp: 'UP', ArrowDown: 'DOWN', ArrowLeft: 'LEFT', ArrowRight: 'RIGHT',
  KeyW: 'UP', KeyS: 'DOWN', KeyA: 'LEFT', KeyD: 'RIGHT',
  Space: 'A', KeyZ: 'A', KeyX: 'B', Enter: 'START', Backspace: 'SELECT',
};
const CONTROLS: readonly InputName[] = ['UP', 'LEFT', 'RIGHT', 'DOWN', 'A', 'B', 'START', 'SELECT'];

export default function KaplayHostDemo({ initialCartridge }: { initialCartridge?: string }) {
  const defaultCartridge: CartridgeKey =
    VETTED_CARTRIDGES.find(c => c.id === initialCartridge)?.id ?? 'gem-miner';
  const sandbox = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const session = useRef<HostSession | null>(null);
  const soundEngine = useRef<SlopboySoundEngine | null>(null);
  const held = useRef(new Set<InputName>());
  const lastFrame = useRef<Uint8Array | null>(null);
  const paletteRef = useRef<V2PaletteId>('moss');
  const [cartridgeId, setCartridgeId] = useState<CartridgeKey>(defaultCartridge);
  const [palette, setPalette] = useState<V2PaletteId>('moss');
  const [muted, setMuted] = useState(false);
  const [state, setState] = useState('booting');
  const [error, setError] = useState('');
  const [frames, setFrames] = useState(0);
  const [presentFps, setPresentFps] = useState(0);
  const fpsWindow = useRef({ time: 0, frames: 0 });
  const [diagnostics, setDiagnostics] = useState<KaplayDiagnostics | null>(null);

  const activeCartridge = VETTED_CARTRIDGES.find(c => c.id === cartridgeId) ?? VETTED_CARTRIDGES[0];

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
    ctx.imageSmoothingEnabled = false;
    ctx.putImageData(rasterizeFrame(pixels, V2_DEVICE_1000.display.width,
      V2_DEVICE_1000.display.height, V2_LCD_PALETTES[paletteRef.current].colors), 0, 0);
  }, []);

  useEffect(() => {
    paletteRef.current = palette;
    if (lastFrame.current) paint(lastFrame.current);
  }, [palette, paint]);

  useEffect(() => {
    session.current?.setMuted(muted);
  }, [muted]);

  useEffect(() => {
    const target = sandbox.current;
    if (!target) return;
    let live = true;
    fpsWindow.current = { time: 0, frames: 0 };
    const adapter = new KaplayEngineAdapter({
      container: target,
      sandboxUrl: activeCartridge.sandboxUrl,
      onDiagnostics: metric => {
        if (!live) return;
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
      hardware: V2_DEVICE_1000,
      adapter,
      saveDriver: browserSaveDriver,
      muted,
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
      } catch (e) {
        if (live) setError(String(e));
      }
    })();
    return () => {
      live = false;
      held.current.clear();
      session.current = null;
      void host.dispose();
    };
  }, [activeCartridge, paint, playHostTone, playHostSfx]);

  const syncButtons = useCallback(() => session.current?.setButtons([...held.current]), []);
  const press = useCallback((key: InputName) => {
    held.current.add(key);
    syncButtons();
  }, [syncButtons]);
  const release = useCallback((key: InputName) => {
    held.current.delete(key);
    syncButtons();
  }, [syncButtons]);

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey ||
          event.target instanceof HTMLElement && event.target.closest('input,textarea,select')) return;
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
    event.currentTarget.setPointerCapture(event.pointerId);
    press(key);
  };
  const upPointer = (key: InputName) => (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    release(key);
  };
  const restart = () => {
    held.current.clear();
    void session.current?.restart();
  };
  const togglePause = () => {
    const host = session.current;
    if (host?.state === 'running') host.pause();
    else if (host?.state === 'paused') host.resume();
  };
  const switchCartridge = (nextId: CartridgeKey) => {
    setError('');
    setFrames(0);
    setPresentFps(0);
    setDiagnostics(null);
    setState('booting');
    setCartridgeId(nextId);
  };

  return <main className="kaplay-host-lab">
    <header className="kaplay-host-header">
      <span className="kaplay-host-eyebrow">SLOPBOY ENGINE LAB · KAPLAY 3001.0.19</span>
      <h1>{activeCartridge.title}</h1>
      <p>HostSession + isolated KAPLAY renderer. This is a vetted local cartridge test, not public game publishing.</p>
    </header>

    <section className="kaplay-host-screens" aria-label="Presentation and renderer comparison">
      <div className="kaplay-host-stage">
        <span className="kaplay-host-screen-label">DEVICE DISPLAY <small>160 × 144 · 4 indexed shades</small></span>
        <div className="kaplay-host-display">
          <canvas ref={canvas} width={160} height={144} role="img" aria-label={`${activeCartridge.title} indexed-color display`} />
        </div>
        <p className="kaplay-host-help">This is the only player-facing image. Pixel-perfect output without a ghost overlay.</p>
      </div>
      <aside className="kaplay-host-raw">
        <span className="kaplay-host-screen-label">RAW WEBGL <small>Live diagnostic · separate viewport</small></span>
        <div ref={sandbox} className="kaplay-host-sandbox" aria-label="Live raw engine renderer, diagnostic only" />
        <p className="kaplay-host-help">The source stays visibly composited to avoid Chromium throttling. It never overlays the LCD.</p>
      </aside>
    </section>

    <section className="kaplay-host-panel" aria-label="Game controls">
      <h2>Controls <small>Keyboard: WASD / arrows · A: Space/Z · B: X</small></h2>
      <div className="kaplay-host-controls">
        {CONTROLS.map(key => <button key={key} type="button" aria-label={key + ' button'}
          onPointerDown={downPointer(key)} onPointerUp={upPointer(key)}
          onPointerCancel={upPointer(key)} onLostPointerCapture={upPointer(key)}
          className="kaplay-host-key">{key}</button>)}
      </div>
      <div className="kaplay-host-toolbar">
        <label className="kaplay-host-palette">Cartridge
          <select value={cartridgeId} onChange={e => switchCartridge(e.target.value as CartridgeKey)}>
            {VETTED_CARTRIDGES.map(cart => <option key={cart.id} value={cart.id}>{cart.title}</option>)}
          </select>
        </label>
        <button type="button" onClick={togglePause} className="kaplay-host-action">Pause / Resume</button>
        <button type="button" onClick={restart} className="kaplay-host-action">Restart</button>
        <button type="button" onClick={() => setMuted(prev => !prev)} className="kaplay-host-action">
          {muted ? 'Unmute audio' : 'Mute audio'}
        </button>
        <label className="kaplay-host-palette">LCD palette
          <select value={palette} onChange={e => setPalette(e.target.value as V2PaletteId)}>
            {Object.entries(V2_LCD_PALETTES).map(([key, value]) => <option key={key} value={key}>{value.name}</option>)}
          </select>
        </label>
      </div>
    </section>

    <section className="kaplay-host-panel" aria-label="Runtime metrics">
      <h2>Runtime diagnostics</h2>
      <dl className="kaplay-host-metrics">
        <div><dt>Host</dt><dd data-testid="kaplay-host-state">{state}</dd></div>
        <div><dt>Frames received</dt><dd data-testid="kaplay-host-frames">{frames}</dd></div>
        <div><dt>Presentation FPS</dt><dd data-testid="kaplay-host-fps">{presentFps || '—'}</dd></div>
        <div><dt>Opaque origin</dt><dd>{String(diagnostics?.opaque ?? false)}</dd></div>
        <div><dt>WebGL</dt><dd>{String(diagnostics?.webgl ?? false)}</dd></div>
        <div><dt>Audio tones</dt><dd>{diagnostics?.audioTones ?? 0}</dd></div>
        <div><dt>Average capture</dt><dd>{diagnostics?.averageCaptureMs.toFixed(2) ?? '—'} ms</dd></div>
      </dl>
      {error && <p role="alert" className="kaplay-host-error">{error}</p>}
    </section>
  </main>;
}
