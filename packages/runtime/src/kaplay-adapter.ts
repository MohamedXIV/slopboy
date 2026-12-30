/**
 * Slopboy KAPLAY Production Engine Adapter.
 *
 * Implements the EngineAdapter interface for KAPLAY 3001.0.19 cartridges:
 * - Version-pinned runtime reference: kaplay@3001.0.19.
 * - Secure opaque-origin iframe sandbox with strict CSP (default-src 'none', connect-src 'none', worker-src 'none').
 * - Boot & frame watchdog timers with fail-closed termination for hung/infinite-loop cartridges.
 * - Global bridge message rate-limiting (sliding 1s window) against postMessage flood DoS.
 * - Save budget (8 KiB UTF-8, no null bytes) and rate-limiting against storage flood attacks.
 * - Host-mediated procedural audio bridge with strict bounds and rate-limiting (media-src stays 'none').
 * - Consecutive invalid-frame kill switch to stop malformed/spoofed frame floods.
 * - Host-mediated input forwarding (allowlisted UP, DOWN, LEFT, RIGHT, A, B, START, SELECT).
 * - Output frame quantization: device-defined logical resolution and indexed colors.
 * - Separate visible source viewport to avoid double-compositing over the
 *   indexed-color host canvas while keeping compositor scheduling active.
 * - Explicit experimental status per ADR-004 until cross-browser isolation gate (#4/#33) is closed.
 */

import {
  VALID_AUDIO_WAVES,
  type AudioWave,
  type EngineAdapter,
  type HostBridge,
  type InputName,
} from './host-api.ts';
import { validateFrame } from './protocol.ts';
import {
  SFX_DEFAULT_GAIN,
  SFX_MAX_GAIN,
  SFX_MAX_PITCH,
  SFX_MIN_PITCH,
  isValidSoundEffectId,
} from './sound-bank.ts';

export const KAPLAY_ENGINE_ID = 'kaplay';
export const KAPLAY_ENGINE_VERSION = '3001.0.19';
export const KAPLAY_ADAPTER_PROTOCOL = 1;
export const KAPLAY_SANDBOX_SCOPE = 'slopboy-v2-kaplay-spike';

export const KAPLAY_MAX_SAVE_BYTES = 8192;
export const KAPLAY_DEFAULT_BOOT_TIMEOUT_MS = 5000;
export const KAPLAY_DEFAULT_FRAME_TIMEOUT_MS = 2500;
export const KAPLAY_DEFAULT_MIN_SAVE_INTERVAL_MS = 250;
export const KAPLAY_DEFAULT_MAX_INVALID_FRAMES = 5;
export const KAPLAY_DEFAULT_MAX_MESSAGES_PER_SEC = 180;
export const KAPLAY_MAX_ERROR_REASON_CHARS = 160;

export const KAPLAY_MIN_AUDIO_FREQ_HZ = 80;
export const KAPLAY_MAX_AUDIO_FREQ_HZ = 4000;
export const KAPLAY_MIN_AUDIO_DURATION_MS = 10;
export const KAPLAY_MAX_AUDIO_DURATION_MS = 1500;
export const KAPLAY_MAX_AUDIO_GAIN = 0.5;
export const KAPLAY_DEFAULT_MIN_AUDIO_INTERVAL_MS = 25;

const ALLOWED_INPUTS: ReadonlySet<InputName> = new Set<InputName>([
  'UP',
  'DOWN',
  'LEFT',
  'RIGHT',
  'A',
  'B',
  'START',
  'SELECT',
]);

const REQUIRED_CSP_DIRECTIVES = [
  'Content-Security-Policy',
  "default-src 'none'",
  "connect-src 'none'",
  "frame-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
] as const;

export function isVettedKaplaySandboxDocument(html: string): boolean {
  if (!html || new TextEncoder().encode(html).byteLength > 8 * 1024 * 1024) {
    return false;
  }
  if (html.includes("'unsafe-eval'")) {
    return false;
  }
  return REQUIRED_CSP_DIRECTIVES.every(directive => html.includes(directive));
}

function sanitizeSandboxReason(reason: unknown): string {
  const raw = String(reason || 'KAPLAY sandbox error')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim();
  return (raw || 'KAPLAY sandbox error').slice(0, KAPLAY_MAX_ERROR_REASON_CHARS);
}

export interface KaplayDiagnostics {
  readonly opaque: boolean;
  readonly webgl: boolean;
  readonly captureMs: number;
  readonly gameTicks: number;
  readonly framesDelivered: number;
  readonly averageCaptureMs: number;
  readonly invalidFrames: number;
  readonly audioTones: number;
  readonly audioSfx: number;
  readonly messagesReceived: number;
  readonly rejectedMessages: number;
  readonly terminated: boolean;
}

export interface KaplayAdapterOptions {
  readonly sandboxUrl?: string;
  readonly sandboxHtml?: string;
  readonly container?: HTMLElement;
  readonly onDiagnostics?: (diagnostics: KaplayDiagnostics) => void;
  /** For non-DOM test environments */
  readonly messageChannelPort?: MessagePort;
  /** Maximum time to wait for sandbox ready handshake before fail-closed termination. */
  readonly bootTimeoutMs?: number;
  /** Maximum time between valid frames while running before fail-closed termination. */
  readonly frameTimeoutMs?: number;
  /** Minimum interval between accepted save writes to prevent storage flood attacks. */
  readonly minSaveIntervalMs?: number;
  /** Minimum interval between accepted procedural audio tones to prevent audio flood DoS. */
  readonly minAudioIntervalMs?: number;
  /** Maximum consecutive invalid frames before terminating a misbehaving cartridge. */
  readonly maxInvalidFrames?: number;
  /** Maximum bridge messages per 1-second window before fail-closed termination. */
  readonly maxMessagesPerSecond?: number;
  /** Optional indexed RGB palette (#rrggbb) for multi-color devices (> 4 shades). */
  readonly palette?: readonly string[];
}

export class KaplayEngineAdapter implements EngineAdapter {
  readonly engineId = KAPLAY_ENGINE_ID;
  readonly engineVersion = KAPLAY_ENGINE_VERSION;
  readonly protocolVersion = KAPLAY_ADAPTER_PROTOCOL;

  private _host: HostBridge | null = null;
  private _sessionKey = '';
  private _iframe: HTMLIFrameElement | null = null;
  private _options: KaplayAdapterOptions;
  private _running = false;
  private _terminated = false;
  private _messageListener: ((event: MessageEvent) => void) | null = null;
  private _bootWatchdog: ReturnType<typeof setTimeout> | null = null;
  private _frameWatchdog: ReturnType<typeof setTimeout> | null = null;
  private _totalCaptureMs = 0;
  private _totalFrames = 0;
  private _invalidFrames = 0;
  private _consecutiveInvalidFrames = 0;
  private _audioTones = 0;
  private _audioSfx = 0;
  private _messagesReceived = 0;
  private _rejectedMessages = 0;
  private _msgWindowStartMs = 0;
  private _msgWindowCount = 0;
  private _lastSaveAtMs = -Infinity;
  private _lastAudioAtMs = -Infinity;
  private _gameTicks = 0;
  private _lastCaptureMs = 0;
  private _isOpaque = false;
  private _isWebgl = false;
  private _booted = false;

  constructor(options: KaplayAdapterOptions = {}) {
    this._options = options;
  }

  get diagnostics(): KaplayDiagnostics {
    return {
      opaque: this._isOpaque,
      webgl: this._isWebgl,
      captureMs: this._lastCaptureMs,
      gameTicks: this._gameTicks,
      framesDelivered: this._totalFrames,
      averageCaptureMs: this._totalFrames > 0 ? this._totalCaptureMs / this._totalFrames : 0,
      invalidFrames: this._invalidFrames,
      audioTones: this._audioTones,
      audioSfx: this._audioSfx,
      messagesReceived: this._messagesReceived,
      rejectedMessages: this._rejectedMessages,
      terminated: this._terminated,
    };
  }

  async init(bridge: HostBridge): Promise<void> {
    this._host = bridge;
    this._sessionKey = crypto.randomUUID();
    this._booted = false;
    this._terminated = false;
    this._consecutiveInvalidFrames = 0;
    this._audioTones = 0;
    this._audioSfx = 0;
    this._messagesReceived = 0;
    this._rejectedMessages = 0;
    this._msgWindowStartMs = 0;
    this._msgWindowCount = 0;
    this._lastSaveAtMs = -Infinity;
    this._lastAudioAtMs = -Infinity;

    // If running in browser environment with DOM
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      await this.mountIframe();
    } else if (this._options.bootTimeoutMs !== undefined) {
      this.armBootWatchdog();
    }
  }

  private async mountIframe(): Promise<void> {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.setAttribute('referrerpolicy', 'no-referrer');
    iframe.setAttribute('title', 'Slopboy KAPLAY Sandbox');

    // Keep the vetted WebGL source genuinely visible for compositor scheduling.
    // The host places it in a separate diagnostic viewport, never over the
    // indexed-color canvas (which caused a double-image/ghosting artifact).
    const displayWidth = this._host?.display.width ?? 160;
    const displayHeight = this._host?.display.height ?? 144;
    iframe.style.width = `${displayWidth}px`;
    iframe.style.height = `${displayHeight}px`;
    iframe.style.border = 'none';
    iframe.style.display = 'block';
    iframe.style.pointerEvents = 'none';
    iframe.style.position = 'absolute';
    iframe.style.opacity = '1';
    iframe.style.zIndex = '0';

    let documentSource = this._options.sandboxHtml;
    if (!documentSource && this._options.sandboxUrl) {
      const url = new URL(this._options.sandboxUrl, window.location.href);
      if (url.origin !== window.location.origin || !url.pathname.startsWith('/v2/')) {
        throw new Error('KAPLAY sandbox document must be a vetted, same-origin /v2/ resource');
      }
      const resp = await fetch(url.href, { credentials: 'omit', cache: 'no-store', redirect: 'error' });
      if (!resp.ok || Number(resp.headers.get('content-length') || 0) > 8 * 1024 * 1024) {
        throw new Error(`KAPLAY sandbox fetch rejected (${resp.status})`);
      }
      documentSource = await resp.text();
    }
    if (!documentSource || !isVettedKaplaySandboxDocument(documentSource)) {
      throw new Error('Missing or unsafe KAPLAY sandbox document');
    }
    iframe.srcdoc = documentSource;
    const container = this._options.container || document.body;
    this._iframe = iframe;
    // Install listener first: srcdoc can post "boot" immediately on attachment.
    this.setupMessageListener();
    this.armBootWatchdog();
    container.appendChild(iframe);
  }

  private clearWatchdogs(): void {
    if (this._bootWatchdog !== null) {
      clearTimeout(this._bootWatchdog);
      this._bootWatchdog = null;
    }
    if (this._frameWatchdog !== null) {
      clearTimeout(this._frameWatchdog);
      this._frameWatchdog = null;
    }
  }

  private armBootWatchdog(): void {
    if (this._bootWatchdog !== null) clearTimeout(this._bootWatchdog);
    const timeoutMs = this._options.bootTimeoutMs ?? KAPLAY_DEFAULT_BOOT_TIMEOUT_MS;
    if (timeoutMs <= 0) return;
    this._bootWatchdog = setTimeout(() => {
      this._bootWatchdog = null;
      this.terminate('KAPLAY sandbox initialization timeout');
    }, timeoutMs);
  }

  private armFrameWatchdog(): void {
    if (this._frameWatchdog !== null) clearTimeout(this._frameWatchdog);
    if (!this._running || this._terminated) return;
    if (this._iframe === null && this._options.frameTimeoutMs === undefined) return;
    const timeoutMs = this._options.frameTimeoutMs ?? KAPLAY_DEFAULT_FRAME_TIMEOUT_MS;
    if (timeoutMs <= 0) return;
    this._frameWatchdog = setTimeout(() => {
      this._frameWatchdog = null;
      this.terminate('KAPLAY sandbox frame timeout');
    }, timeoutMs);
  }

  private terminate(reason: string): void {
    if (this._terminated) return;
    this._terminated = true;
    this._running = false;
    this.clearWatchdogs();
    this.postToIframe('stop');

    if (this._messageListener && typeof window !== 'undefined') {
      window.removeEventListener('message', this._messageListener);
      this._messageListener = null;
    }
    if (this._iframe && this._iframe.parentNode) {
      this._iframe.parentNode.removeChild(this._iframe);
      this._iframe = null;
    }

    this._host?.diagnostics.reportError(reason);
    this._options.onDiagnostics?.(this.diagnostics);
  }

  private setupMessageListener(): void {
    this._messageListener = (event: MessageEvent) => {
      if (this._terminated) return;
      if (!this._iframe || event.source !== this._iframe.contentWindow || event.origin !== 'null') return;
      this.handleSandboxMessage(event.data);
    };

    window.addEventListener('message', this._messageListener);
  }

  private handleSandboxMessage(msg: unknown): void {
    if (this._terminated) return;

    this._messagesReceived++;
    const maxPerSec = this._options.maxMessagesPerSecond ?? KAPLAY_DEFAULT_MAX_MESSAGES_PER_SEC;
    if (maxPerSec > 0) {
      const now = Date.now();
      if (now - this._msgWindowStartMs >= 1000) {
        this._msgWindowStartMs = now;
        this._msgWindowCount = 1;
      } else {
        this._msgWindowCount++;
        if (this._msgWindowCount > maxPerSec) {
          this._rejectedMessages++;
          this.terminate('KAPLAY sandbox message flood exceeded safety limit');
          return;
        }
      }
    }

    if (!msg || typeof msg !== 'object') {
      this._rejectedMessages++;
      return;
    }
    const payload = msg as Record<string, unknown>;
    if (payload.scope !== KAPLAY_SANDBOX_SCOPE) {
      this._rejectedMessages++;
      return;
    }

    if (payload.type === 'boot') {
      this.handleBoot();
      return;
    }

    if (payload.key !== this._sessionKey) {
      this._rejectedMessages++;
      return;
    }

    if (payload.type === 'ready') {
      if (!this._booted || this._isOpaque) {
        this._rejectedMessages++;
        return;
      }
      const { width, height } = this._host?.display ?? { width: 0, height: 0 };
      const dims = payload.dimensions;
      if (
        payload.opaque !== true ||
        payload.webgl !== true ||
        !Array.isArray(dims) ||
        dims[0] !== width ||
        dims[1] !== height
      ) {
        this._rejectedMessages++;
        this.terminate('KAPLAY sandbox did not verify opaque origin, WebGL and display dimensions');
        return;
      }
      if (this._bootWatchdog !== null) {
        clearTimeout(this._bootWatchdog);
        this._bootWatchdog = null;
      }
      this._isOpaque = true;
      this._isWebgl = true;
      if (this._running) this.armFrameWatchdog();
      return;
    }

    if (payload.type === 'frame' && this._running) {
      this.handleFrameMessage(payload);
      return;
    }

    if (payload.type === 'save') {
      this.handleSaveMessage(payload.value);
      return;
    }

    if (payload.type === 'audio' && this._running) {
      this.handleAudioMessage(payload);
      return;
    }

    if (payload.type === 'sfx' && this._running) {
      this.handleSfxMessage(payload);
      return;
    }

    if (payload.type === 'error') {
      this.terminate(sanitizeSandboxReason(payload.reason));
      return;
    }

    this._rejectedMessages++;
  }

  private handleBoot(): void {
    if (!this._host || this._booted || this._terminated) {
      this._rejectedMessages++;
      return;
    }
    this._booted = true;
    const { width, height, indexedColors } = this._host.display;
    const palettePayload =
      this._options.palette && this._options.palette.length === indexedColors
        ? { palette: [...this._options.palette] }
        : {};
    const displayPayload = { width, height, indexedColors };
    // Load initial save from host bridge and pass to start message
    this._host.save
      .load()
      .then(initialSave => {
        if (this._terminated) return;
        this.postToIframe('start', {
          save: initialSave,
          display: displayPayload,
          ...palettePayload,
        });
      })
      .catch(err => {
        if (this._terminated) return;
        this._host?.diagnostics.reportError(err);
        this.postToIframe('start', {
          save: null,
          display: displayPayload,
          ...palettePayload,
        });
      });
  }

  private handleFrameMessage(msg: Record<string, unknown>): void {
    if (!this._host || this._terminated || !this._isOpaque) {
      this._rejectedMessages++;
      return;
    }
    const pixels = msg.pixels;
    const { width, height, indexedColors } = this._host.display;

    if (!(pixels instanceof Uint8Array) || !validateFrame(pixels, width, height, indexedColors)) {
      this._invalidFrames++;
      this._rejectedMessages++;
      this._consecutiveInvalidFrames++;
      const maxInvalid = this._options.maxInvalidFrames ?? KAPLAY_DEFAULT_MAX_INVALID_FRAMES;
      if (this._consecutiveInvalidFrames >= maxInvalid) {
        this.terminate('Invalid KAPLAY frame flood exceeded safety limit');
      } else {
        this._host.diagnostics.reportError('Invalid KAPLAY frame received');
        this._options.onDiagnostics?.(this.diagnostics);
      }
      return;
    }

    this._consecutiveInvalidFrames = 0;
    this._totalFrames++;
    if (Number.isFinite(msg.captureMs)) {
      this._lastCaptureMs = Number(msg.captureMs);
      this._totalCaptureMs += this._lastCaptureMs;
    }
    if (Number.isFinite(msg.gameTicks)) {
      this._gameTicks = Number(msg.gameTicks);
    }

    if (this._running) this.armFrameWatchdog();
    this._host.display.submitFrame(pixels);
    this._options.onDiagnostics?.(this.diagnostics);
  }

  private handleSaveMessage(value: unknown): void {
    if (!this._host || this._terminated || !this._isOpaque) {
      this._rejectedMessages++;
      return;
    }
    if (value !== null && typeof value !== 'string') {
      this._rejectedMessages++;
      this._host.diagnostics.reportError('Rejected non-string KAPLAY save payload');
      return;
    }
    if (typeof value === 'string') {
      if (value.includes('\0') || new TextEncoder().encode(value).byteLength > KAPLAY_MAX_SAVE_BYTES) {
        this._rejectedMessages++;
        this._host.diagnostics.reportError('KAPLAY save exceeded platform safety budget');
        return;
      }
    }

    const now = Date.now();
    const minInterval = this._options.minSaveIntervalMs ?? KAPLAY_DEFAULT_MIN_SAVE_INTERVAL_MS;
    if (now - this._lastSaveAtMs < minInterval) {
      this._rejectedMessages++;
      this._host.diagnostics.reportError('KAPLAY save rate limit exceeded');
      return;
    }
    this._lastSaveAtMs = now;

    this._host.save.save(value).catch(err => {
      this._host?.diagnostics.reportError(err);
    });
  }

  private handleAudioMessage(msg: Record<string, unknown>): void {
    if (!this._host || this._terminated || !this._isOpaque) {
      this._rejectedMessages++;
      return;
    }
    const freq = msg.freq;
    const durationMs = msg.durationMs;
    const wave = (msg.wave ?? 'square') as AudioWave;
    const gain = msg.gain ?? 0.2;

    if (
      typeof freq !== 'number' ||
      !Number.isFinite(freq) ||
      freq < KAPLAY_MIN_AUDIO_FREQ_HZ ||
      freq > KAPLAY_MAX_AUDIO_FREQ_HZ ||
      typeof durationMs !== 'number' ||
      !Number.isFinite(durationMs) ||
      durationMs < KAPLAY_MIN_AUDIO_DURATION_MS ||
      durationMs > KAPLAY_MAX_AUDIO_DURATION_MS ||
      typeof wave !== 'string' ||
      !VALID_AUDIO_WAVES.has(wave) ||
      typeof gain !== 'number' ||
      !Number.isFinite(gain) ||
      gain <= 0 ||
      gain > KAPLAY_MAX_AUDIO_GAIN
    ) {
      this._rejectedMessages++;
      this._host.diagnostics.reportError('Rejected invalid KAPLAY audio tone');
      return;
    }

    const now = Date.now();
    const minInterval = this._options.minAudioIntervalMs ?? KAPLAY_DEFAULT_MIN_AUDIO_INTERVAL_MS;
    if (now - this._lastAudioAtMs < minInterval) {
      this._rejectedMessages++;
      return;
    }
    this._lastAudioAtMs = now;
    this._audioTones++;

    this._host.audio?.playTone({ freq, durationMs, wave, gain });
    this._options.onDiagnostics?.(this.diagnostics);
  }

  private handleSfxMessage(msg: Record<string, unknown>): void {
    if (!this._host || this._terminated || !this._isOpaque) {
      this._rejectedMessages++;
      return;
    }
    const id = msg.id;
    const gain = msg.gain ?? SFX_DEFAULT_GAIN;
    const pitch = msg.pitch ?? 1;

    if (
      !isValidSoundEffectId(id) ||
      typeof gain !== 'number' ||
      !Number.isFinite(gain) ||
      gain <= 0 ||
      gain > SFX_MAX_GAIN ||
      typeof pitch !== 'number' ||
      !Number.isFinite(pitch) ||
      pitch < SFX_MIN_PITCH ||
      pitch > SFX_MAX_PITCH
    ) {
      this._rejectedMessages++;
      this._host.diagnostics.reportError('Rejected invalid KAPLAY sound effect');
      return;
    }

    const now = Date.now();
    const minInterval = this._options.minAudioIntervalMs ?? KAPLAY_DEFAULT_MIN_AUDIO_INTERVAL_MS;
    if (now - this._lastAudioAtMs < minInterval) {
      this._rejectedMessages++;
      return;
    }
    this._lastAudioAtMs = now;
    this._audioSfx++;

    this._host.audio?.playSfx?.({ id, gain, pitch });
    this._options.onDiagnostics?.(this.diagnostics);
  }

  private postToIframe(type: string, extra: Record<string, unknown> = {}): void {
    if (this._iframe?.contentWindow) {
      this._iframe.contentWindow.postMessage(
        {
          scope: KAPLAY_SANDBOX_SCOPE,
          type,
          key: this._sessionKey,
          ...extra,
        },
        '*'
      );
    }
  }

  start(): void {
    if (this._terminated) return;
    this._running = true;
    this.armFrameWatchdog();
    this.postToIframe('resume');
  }

  pause(): void {
    this._running = false;
    if (this._frameWatchdog !== null) {
      clearTimeout(this._frameWatchdog);
      this._frameWatchdog = null;
    }
    this.postToIframe('pause');
  }

  resume(): void {
    if (this._terminated) return;
    this._running = true;
    this.armFrameWatchdog();
    this.postToIframe('resume');
  }

  restart(): void {
    if (this._terminated) return;
    this._running = true;
    this._consecutiveInvalidFrames = 0;
    this.armFrameWatchdog();
    this.postToIframe('restart');
  }

  setInput(down: readonly InputName[], _pressed?: readonly InputName[]): void {
    if (this._terminated) return;
    const safeDown = Array.from(down).filter(btn => ALLOWED_INPUTS.has(btn));
    this.postToIframe('input', {
      down: safeDown,
    });
  }

  dispose(): void {
    this._running = false;
    this._terminated = true;
    this.clearWatchdogs();
    this.postToIframe('stop');

    if (this._messageListener && typeof window !== 'undefined') {
      window.removeEventListener('message', this._messageListener);
      this._messageListener = null;
    }

    if (this._iframe && this._iframe.parentNode) {
      this._iframe.parentNode.removeChild(this._iframe);
      this._iframe = null;
    }

    this._host = null;
    this._booted = false;
  }
}
