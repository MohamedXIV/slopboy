'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {Alert, Button, Card, Chip, Spinner} from '@heroui/react';
import {V2_DEVICE_1000, getV2DeviceShowcase, getV2HardwareProfile} from '@slopboy/hardware/v2';
import {rasterizeFrame} from '@slopboy/runtime/protocol';
import {HostSession, type HostAudioTone, type InputName} from '@slopboy/runtime/host-api';
import {createSlopboySoundEngine, type HostSfxRequest, type SlopboySoundEngine} from '@slopboy/runtime/sound-bank';
import {
  KaplayEngineAdapter,
  isVettedKaplaySandboxDocument,
  type KaplayDiagnostics,
} from '@slopboy/runtime/kaplay-adapter';
import {browserSaveDriver} from '@slopboy/runtime/save-store';

interface PreviewBundle {
  readonly format: string;
  readonly engine: {readonly id: string; readonly version: string; readonly adapterProtocol: number};
  readonly deviceProfile: string;
  readonly sourceDigest: string;
  readonly bundleDigest: string;
  readonly compiledJs: string;
}

interface PreviewBuildResponse {
  readonly status?: 'ready' | 'failed';
  readonly error?: string;
  readonly code?: string;
  readonly gameId?: string;
  readonly revisionId?: string;
  readonly title?: string;
  readonly bundle?: PreviewBundle;
  readonly diagnostics?: ReadonlyArray<{message: string; line?: number; column?: number}>;
}

const KEYS: Record<string, InputName> = {
  ArrowUp: 'UP',
  ArrowDown: 'DOWN',
  ArrowLeft: 'LEFT',
  ArrowRight: 'RIGHT',
  KeyW: 'UP',
  KeyS: 'DOWN',
  KeyA: 'LEFT',
  KeyD: 'RIGHT',
  Space: 'A',
  KeyZ: 'A',
  KeyX: 'B',
  Enter: 'START',
  Backspace: 'SELECT',
};

const CONTROLS: readonly InputName[] = ['UP', 'LEFT', 'RIGHT', 'DOWN', 'A', 'B', 'START', 'SELECT'];

function safeJsLiteral(source: string): string {
  return JSON.stringify(source)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export default function PrivateKaplayPreview({
  gameId,
  revisionId,
}: {
  gameId: string;
  revisionId?: string;
}) {
  const sandboxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sessionRef = useRef<HostSession | null>(null);
  const soundEngineRef = useRef<SlopboySoundEngine | null>(null);
  const heldRef = useRef(new Set<InputName>());
  const lastFrameRef = useRef<Uint8Array | null>(null);
  const paletteRef = useRef<string>('moss');

  const [palette, setPalette] = useState<string>('moss');
  const [buildState, setBuildState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [buildMeta, setBuildMeta] = useState<{
    title: string;
    revisionId: string;
    bundle: PreviewBundle;
  } | null>(null);
  const [buildDiagnostics, setBuildDiagnostics] = useState<
    ReadonlyArray<{message: string; line?: number; column?: number}>
  >([]);
  const [buildError, setBuildError] = useState('');
  const [runtimeState, setRuntimeState] = useState('booting');
  const [runtimeError, setRuntimeError] = useState('');
  const [diagnostics, setDiagnostics] = useState<KaplayDiagnostics | null>(null);
  const [bootNonce, setBootNonce] = useState(0);

  const activeHardware = buildMeta
    ? getV2HardwareProfile(buildMeta.bundle.deviceProfile) ?? V2_DEVICE_1000
    : V2_DEVICE_1000;
  const activeShowcase = getV2DeviceShowcase(activeHardware.id);
  const activePalettes = useMemo(() => activeShowcase?.palettes ?? [], [activeShowcase]);
  const activePaletteId = activePalettes.some((item) => item.id === palette)
    ? palette
    : activeShowcase?.defaultPaletteId ?? activePalettes[0]?.id ?? '';

  const triggerReload = useCallback(() => {
    setBuildState('loading');
    setBuildError('');
    setBuildDiagnostics([]);
    setRuntimeError('');
    setRuntimeState('booting');
    setBootNonce((n) => n + 1);
  }, []);

  const paint = useCallback((pixels: Uint8Array) => {
    const ctx = canvasRef.current?.getContext('2d', {alpha: false});
    const selectedPalette = activePalettes.find((item) => item.id === paletteRef.current)
      ?? activePalettes.find((item) => item.id === activeShowcase?.defaultPaletteId)
      ?? activePalettes[0];
    if (!ctx || !selectedPalette) return;
    ctx.imageSmoothingEnabled = false;
    ctx.putImageData(
      rasterizeFrame(
        pixels,
        activeHardware.display.width,
        activeHardware.display.height,
        selectedPalette.colors,
      ),
      0,
      0,
    );
  }, [activeHardware, activePalettes, activeShowcase]);

  useEffect(() => {
    paletteRef.current = activePaletteId;
    if (lastFrameRef.current) paint(lastFrameRef.current);
  }, [activePaletteId, paint]);

  useEffect(() => {
    const controller = new AbortController();
    const query = revisionId ? `?revision=${encodeURIComponent(revisionId)}` : '';
    const url = `/api/manage/games/${encodeURIComponent(gameId)}/preview-build${query}`;

    fetch(url, {cache: 'no-store', signal: controller.signal})
      .then(async (resp) => {
        const data = (await resp.json()) as PreviewBuildResponse;
        if (controller.signal.aborted) return;
        if (resp.ok && data.status === 'ready' && data.bundle && data.revisionId) {
          setBuildMeta({
            title: data.title || 'Private draft',
            revisionId: data.revisionId,
            bundle: data.bundle,
          });
          setBuildState('ready');
          return;
        }
        setBuildDiagnostics(Array.isArray(data.diagnostics) ? data.diagnostics : []);
        setBuildError(
          data.error === 'NOT_FOUND'
            ? 'No saved private source draft was found for this game yet. Save a draft first.'
            : data.error === 'UNAUTHENTICATED'
              ? 'Sign in again to preview your private game.'
              : data.code
                ? `Build check rejected this draft (${data.code}).`
                : 'Could not prepare a private preview build right now.',
        );
        setBuildState('failed');
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setBuildError('Could not load the private preview build. Try again.');
        setBuildState('failed');
      });

    return () => controller.abort();
  }, [gameId, revisionId, bootNonce]);

  useEffect(() => {
    if (buildState !== 'ready' || !buildMeta || !sandboxRef.current) return;
    const target = sandboxRef.current;
    let live = true;

    const controller = new AbortController();
    (async () => {
      try {
        const resp = await fetch('/v2/kaplay-runtime-shell.html', {
          credentials: 'omit',
          cache: 'no-store',
          redirect: 'error',
          signal: controller.signal,
        });
        if (!resp.ok) throw new Error(`Pinned KAPLAY runtime shell unavailable (${resp.status})`);
        const shellTemplate = await resp.text();
        const placeholder = '__SLOPBOY_CARTRIDGE_SOURCE__';
        const firstIdx = shellTemplate.indexOf(placeholder);
        if (firstIdx === -1 || firstIdx !== shellTemplate.lastIndexOf(placeholder)) {
          throw new Error('Pinned KAPLAY runtime shell is incomplete');
        }
        const sandboxHtml = shellTemplate.replace(
          placeholder,
          () => safeJsLiteral(buildMeta.bundle.compiledJs),
        );
        if (!isVettedKaplaySandboxDocument(sandboxHtml)) {
          throw new Error('Sandbox document failed strict CSP verification');
        }
        if (!live) return;

        const adapter = new KaplayEngineAdapter({
          container: target,
          sandboxHtml,
          onDiagnostics: (metric) => {
            if (!live) return;
            if (metric.framesDelivered % 5 === 0 || metric.terminated) {
              setDiagnostics(metric);
            }
          },
        });
        const host = new HostSession({
          gameId,
          revisionId: buildMeta.revisionId,
          hardware: activeHardware,
          adapter,
          saveDriver: browserSaveDriver,
          onFrame: (pixels) => {
            lastFrameRef.current = new Uint8Array(pixels);
            paint(pixels);
          },
          onTone: (tone: HostAudioTone) => {
            if (!soundEngineRef.current) {
              soundEngineRef.current = createSlopboySoundEngine({mode: 'hybrid'});
            }
            soundEngineRef.current.playTone(tone);
          },
          onSfx: (sfx: HostSfxRequest) => {
            if (!soundEngineRef.current) {
              soundEngineRef.current = createSlopboySoundEngine({mode: 'hybrid'});
            }
            soundEngineRef.current.playSfx(sfx);
          },
          onStateChange: (next) => {
            if (live) setRuntimeState(next);
          },
          onError: (e) => {
            if (live) setRuntimeError(e.message);
          },
        });
        sessionRef.current = host;
        await host.init();
        if (!live) return;
        await host.start();
      } catch (err) {
        if (live && !controller.signal.aborted) {
          setRuntimeError(err instanceof Error ? err.message : String(err));
          setRuntimeState('error');
        }
      }
    })();

    return () => {
      live = false;
      controller.abort();
      heldRef.current.clear();
      const active = sessionRef.current;
      sessionRef.current = null;
      if (active) void active.dispose();
    };
  }, [buildState, buildMeta, gameId, paint, activeHardware]);

  const syncButtons = useCallback(() => {
    sessionRef.current?.setButtons([...heldRef.current]);
  }, []);

  const press = useCallback(
    (key: InputName) => {
      heldRef.current.add(key);
      syncButtons();
    },
    [syncButtons],
  );

  const release = useCallback(
    (key: InputName) => {
      heldRef.current.delete(key);
      syncButtons();
    },
    [syncButtons],
  );

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (
        event.repeat ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        (event.target instanceof HTMLElement && event.target.closest('input,textarea,select'))
      ) {
        return;
      }
      const key = KEYS[event.code];
      if (key) {
        event.preventDefault();
        press(key);
      }
    };
    const up = (event: KeyboardEvent) => {
      const key = KEYS[event.code];
      if (key) {
        event.preventDefault();
        release(key);
      }
    };
    const blur = () => {
      heldRef.current.clear();
      syncButtons();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, [press, release, syncButtons]);

  const touchHandlers = (control: InputName) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      press(control);
    },
    onPointerUp: () => release(control),
    onPointerLeave: () => release(control),
    onPointerCancel: () => release(control),
  });

  if (buildState === 'loading') {
    return (
      <Card className="border border-border p-6">
        <div role="status" className="flex items-center gap-3 py-6 text-sm text-muted">
          <Spinner size="sm" />
          <span>Validating and compiling your private draft in isolated build mode…</span>
        </div>
      </Card>
    );
  }

  if (buildState === 'failed') {
    return (
      <Card className="border border-border p-6 space-y-4">
        <Alert status="danger">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>Private preview build failed</Alert.Title>
            <Alert.Description>{buildError}</Alert.Description>
            {buildDiagnostics.length > 0 && (
              <ul className="mt-2 list-disc space-y-1 pl-4 font-mono text-xs">
                {buildDiagnostics.map((item, idx) => (
                  <li key={idx}>
                    {item.line ? `Line ${item.line}${item.column ? `:${item.column}` : ''}: ` : ''}
                    {item.message}
                  </li>
                ))}
              </ul>
            )}
          </Alert.Content>
        </Alert>
        <Button type="button" variant="secondary" size="sm" onPress={triggerReload}>
          Retry build
        </Button>
      </Card>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <Card className="border border-border p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Chip size="sm" color="accent" variant="soft">
              OWNER PREVIEW
            </Chip>
            <Chip size="sm" variant="soft" className="font-mono">
              {buildMeta?.bundle.engine.id}@{buildMeta?.bundle.engine.version}
            </Chip>
            <Chip
              size="sm"
              color={diagnostics?.terminated || runtimeError ? 'danger' : 'success'}
              variant="soft"
            >
              {diagnostics?.terminated ? 'Watchdog stopped' : runtimeState}
            </Chip>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onPress={() => {
                if (runtimeState === 'paused') sessionRef.current?.resume();
                else sessionRef.current?.pause();
              }}
            >
              {runtimeState === 'paused' ? 'Resume' : 'Pause'}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onPress={triggerReload}
            >
              Restart
            </Button>
          </div>
        </div>

        <div className="relative mx-auto flex w-full max-w-[420px] flex-col items-center gap-4 rounded-2xl border border-border bg-[#172528] p-5">
          <canvas
            ref={canvasRef}
            width={activeHardware.display.width}
            height={activeHardware.display.height}
            aria-label={`Private KAPLAY game preview screen (${activeHardware.display.width} by ${activeHardware.display.height}, ${activeHardware.display.indexedColors} colors)`}
            className="w-full rounded-lg border border-white/10 bg-[#dce9b1]"
            style={{aspectRatio: `${activeHardware.display.width} / ${activeHardware.display.height}`, imageRendering: 'pixelated'}}
          />
          <div className="flex flex-wrap justify-center gap-2">
            {CONTROLS.map((ctrl) => (
              <button
                key={ctrl}
                type="button"
                className="rounded-full border border-white/15 bg-white/5 px-3 py-1.5 font-mono text-xs text-[#edf4e5] active:bg-white/20"
                {...touchHandlers(ctrl)}
              >
                {ctrl}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs text-muted uppercase">LCD Palette:</span>
          {activePalettes.map((item) => (
            <Button
              key={item.id}
              type="button"
              size="sm"
              variant={activePaletteId === item.id ? 'primary' : 'ghost'}
              onPress={() => setPalette(item.id)}
            >
              {item.name}
            </Button>
          ))}
        </div>

        {runtimeError && (
          <Alert status="danger">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>Sandbox halted this cartridge</Alert.Title>
              <Alert.Description>{runtimeError}</Alert.Description>
            </Alert.Content>
          </Alert>
        )}
      </Card>

      <div className="space-y-4">
        <Card className="border border-border p-5 space-y-3">
          <p className="font-mono text-xs tracking-[0.12em] text-muted uppercase">
            Sandbox isolation
          </p>
          <dl className="space-y-2 text-xs">
            <div className="flex justify-between gap-2">
              <dt className="text-muted">Origin</dt>
              <dd className="font-mono">{diagnostics?.opaque ? 'opaque (null)' : 'verifying…'}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted">Network CSP</dt>
              <dd className="font-mono">connect-src &apos;none&apos;</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted">Frames</dt>
              <dd className="font-mono">{diagnostics?.framesDelivered ?? 0}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted">Bundle SHA-256</dt>
              <dd className="font-mono">{buildMeta?.bundle.bundleDigest.slice(0, 12)}…</dd>
            </div>
          </dl>
          <p className="text-xs leading-relaxed text-muted">
            Only your verified account can open this preview. The draft stays private and never
            appears in the public library until reviewed.
          </p>
        </Card>

        <Card className="border border-border p-4 space-y-2">
          <p className="font-mono text-[11px] tracking-[0.12em] text-muted uppercase">
            Isolated WebGL source viewport
          </p>
          <div
            ref={sandboxRef}
            className="relative overflow-hidden rounded border border-border bg-black"
            style={{width: activeHardware.display.width, height: activeHardware.display.height}}
          />
        </Card>
      </div>
    </div>
  );
}
