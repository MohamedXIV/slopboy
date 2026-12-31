'use client';

import {useEffect,useState} from 'react';
import {createPortal} from 'react-dom';
import dynamic from 'next/dynamic';
import type {Slopboy3DDeviceProfile} from './slopboy-3d-textures';
import './v2-player-polish.css';

const Slopboy3DStage = dynamic(() => import('./Slopboy3DStage'), {
  ssr: false,
  loading: () => (
    <div className="v2-3d-fallback" role="status">
      <strong>Loading 3D handheld…</strong>
    </div>
  ),
});

const ZOOM_MIN = 0.85;
const ZOOM_MAX = 1.6;
const ZOOM_STEP = 0.15;

type ShellViewMode = '2d' | '2.5d' | '3d';

const TILT_PRESETS = [
  {id: 'hero', label: 'Hero', rx: -7, ry: 16},
  {id: 'left', label: 'Left', rx: -6, ry: -18},
  {id: 'profile', label: 'Profile', rx: -4, ry: 28},
  {id: 'flat', label: 'Flat', rx: 0, ry: 0},
] as const;

function dispatchSelectKey(type: 'keydown' | 'keyup') {
  window.dispatchEvent(new KeyboardEvent(type, {key: 'Backspace', code: 'Backspace', bubbles: true}));
}

/**
 * Enhances the canonical player without altering game runtime isolation:
 * - Adds a SELECT touch button alongside START in Game-only mode.
 * - Adds player-controlled Zoom controls in Fullscreen Console view.
 * - Adds optional 2.5D tilted perspective and true WebGL2 3D view toggles in the control bar
 *   (keeping Restart as the sole match for `.v2-controlbar button:last-child`).
 */
export default function PlayerStageEnhancer({
  deviceProfile,
  gameTitle,
}: {
  deviceProfile?: Slopboy3DDeviceProfile;
  gameTitle?: string;
} = {}) {
  const [facepad, setFacepad] = useState<HTMLElement | null>(null);
  const [selectHeld, setSelectHeld] = useState(false);
  const [fsStage, setFsStage] = useState<HTMLElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [controlSlot, setControlSlot] = useState<HTMLElement | null>(null);
  const [controlBar, setControlBar] = useState<HTMLElement | null>(null);
  const [stageEl, setStageEl] = useState<HTMLElement | null>(null);
  const [shellMode, setShellMode] = useState<ShellViewMode>('2d');
  const [tiltRx, setTiltRx] = useState(-7);
  const [tiltRy, setTiltRy] = useState(16);

  useEffect(() => {
    let insertedSlot: HTMLSpanElement | null = null;

    const ensureControlSlot = (bar: HTMLElement | null) => {
      if (!bar) {
        setControlSlot(null);
        return;
      }
      if (insertedSlot && insertedSlot.parentElement === bar) {
        setControlSlot(insertedSlot);
        return;
      }
      const existing = bar.querySelector<HTMLSpanElement>('[data-sb-3d-slot="true"]');
      if (existing) {
        insertedSlot = existing;
        setControlSlot(existing);
        return;
      }
      const slot = document.createElement('span');
      slot.dataset.sb3dSlot = 'true';
      slot.style.display = 'contents';
      const restartBtn = bar.lastElementChild;
      if (restartBtn) bar.insertBefore(slot, restartBtn);
      else bar.appendChild(slot);
      insertedSlot = slot;
      setControlSlot(slot);
    };

    const syncTargets = () => {
      const pad = document.querySelector<HTMLElement>('.v2-game-touch .v2-facepad');
      setFacepad(prev => (prev === pad ? prev : pad));

      const bar = document.querySelector<HTMLElement>('.v2-controlbar');
      setControlBar(prev => (prev === bar ? prev : bar));
      ensureControlSlot(bar);

      const stage = document.querySelector<HTMLElement>('.v2-device-stage');
      setStageEl(prev => (prev === stage ? prev : stage));

      // Automatically exit 2.5D / 3D view if user switches into Game-only mode
      if (stage?.classList.contains('v2-game-mode')) {
        setShellMode('2d');
      }

      const fs = document.fullscreenElement;
      const isConsoleFullscreen =
        fs instanceof HTMLElement &&
        fs.classList.contains('v2-device-stage') &&
        !fs.classList.contains('v2-game-mode') &&
        !fs.classList.contains('v2-3d-active');

      setFsStage(prev => {
        const next = isConsoleFullscreen ? fs : null;
        if (prev && prev !== next) prev.style.removeProperty('--v2-fs-zoom');
        return next;
      });
      if (!isConsoleFullscreen) setZoom(1);
    };

    syncTargets();
    const observer = new MutationObserver(syncTargets);
    observer.observe(document.body, {childList: true, subtree: true, attributes: true, attributeFilter: ['class']});
    document.addEventListener('fullscreenchange', syncTargets);
    return () => {
      observer.disconnect();
      document.removeEventListener('fullscreenchange', syncTargets);
      insertedSlot?.remove();
    };
  }, []);

  useEffect(() => {
    if (!stageEl) return;
    stageEl.classList.toggle('v2-3d-active', shellMode === '3d');
    stageEl.classList.toggle('v2-25d-active', shellMode === '2.5d');
    if (shellMode === '2.5d') {
      stageEl.style.setProperty('--v2-25d-rx', `${tiltRx}deg`);
      stageEl.style.setProperty('--v2-25d-ry', `${tiltRy}deg`);
    } else {
      stageEl.style.removeProperty('--v2-25d-rx');
      stageEl.style.removeProperty('--v2-25d-ry');
    }
    return () => {
      stageEl.classList.remove('v2-3d-active', 'v2-25d-active');
      stageEl.style.removeProperty('--v2-25d-rx');
      stageEl.style.removeProperty('--v2-25d-ry');
    };
  }, [stageEl, shellMode, tiltRx, tiltRy]);

  // Interactive pointer drag-to-orbit on the stage while in 2.5D mode
  useEffect(() => {
    if (!stageEl || shellMode !== '2.5d') return;
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let baseRx = tiltRx;
    let baseRy = tiltRy;

    const onDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('button,input,select,a')) return;
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      baseRx = tiltRx;
      baseRy = tiltRy;
      stageEl.classList.add('v2-25d-dragging');
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      setTiltRy(Math.max(-36, Math.min(36, Math.round(baseRy + dx * 0.3))));
      setTiltRx(Math.max(-24, Math.min(24, Math.round(baseRx - dy * 0.25))));
    };
    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      stageEl.classList.remove('v2-25d-dragging');
    };

    stageEl.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      stageEl.classList.remove('v2-25d-dragging');
      stageEl.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [stageEl, shellMode, tiltRx, tiltRy]);

  useEffect(() => {
    if (!fsStage) return;
    fsStage.style.setProperty('--v2-fs-zoom', zoom.toFixed(2));
    return () => {
      fsStage.style.removeProperty('--v2-fs-zoom');
    };
  }, [fsStage, zoom]);

  const stepZoom = (delta: number) => {
    setZoom(current => {
      const next = Math.round((current + delta) * 100) / 100;
      return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next));
    });
  };

  const selectShellMode = (target: ShellViewMode) => {
    const next: ShellViewMode = shellMode === target ? '2d' : target;
    if (next !== '2d' && stageEl?.classList.contains('v2-game-mode') && controlBar) {
      const modeBtn = controlBar.querySelector<HTMLButtonElement>('button');
      modeBtn?.click();
    }
    setShellMode(next);
  };

  return (
    <>
      {controlSlot &&
        createPortal(
          <>
            <button
              type="button"
              className={shellMode === '2.5d' ? 'is-active' : ''}
              aria-pressed={shellMode === '2.5d'}
              data-testid="toggle-25d-view"
              onClick={() => selectShellMode('2.5d')}
            >
              {shellMode === '2.5d' ? '▣ 2D Console' : '◧ 2.5D view'}
            </button>
            <button
              type="button"
              className={shellMode === '3d' ? 'is-active' : ''}
              aria-pressed={shellMode === '3d'}
              data-testid="toggle-3d-view"
              onClick={() => selectShellMode('3d')}
            >
              {shellMode === '3d' ? '▣ 2D Console' : '◇ 3D view'}
            </button>
            {/* Trailing sentinel ensures these buttons never match `.v2-controlbar button:last-child` (Restart). */}
            <span hidden aria-hidden="true" />
          </>,
          controlSlot
        )}

      {shellMode === '2.5d' && stageEl &&
        createPortal(
          <div className="v2-3d-hud-bar" role="group" aria-label="2.5D handheld angle presets" data-testid="v2-25d-hud">
            {TILT_PRESETS.map(p => (
              <button
                key={p.id}
                type="button"
                className={tiltRx === p.rx && tiltRy === p.ry ? 'is-active' : ''}
                onClick={() => {
                  setTiltRx(p.rx);
                  setTiltRy(p.ry);
                }}
              >
                {p.label}
              </button>
            ))}
          </div>,
          stageEl
        )}

      {shellMode === '3d' && stageEl &&
        createPortal(
          <Slopboy3DStage stageEl={stageEl} deviceProfile={deviceProfile} gameTitle={gameTitle} />,
          stageEl
        )}

      {facepad &&
        createPortal(
          <button
            type="button"
            className={'v2-button v2-system' + (selectHeld ? ' held' : '')}
            aria-label="Select"
            onPointerDown={e => {
              e.preventDefault();
              setSelectHeld(true);
              dispatchSelectKey('keydown');
            }}
            onPointerUp={() => {
              if (!selectHeld) return;
              setSelectHeld(false);
              dispatchSelectKey('keyup');
            }}
            onPointerCancel={() => {
              if (!selectHeld) return;
              setSelectHeld(false);
              dispatchSelectKey('keyup');
            }}
            onPointerLeave={() => {
              if (!selectHeld) return;
              setSelectHeld(false);
              dispatchSelectKey('keyup');
            }}
          >
            SELECT
          </button>,
          facepad
        )}

      {fsStage &&
        createPortal(
          <div className="v2-fs-zoom-bar" role="group" aria-label="Console zoom controls" data-testid="fullscreen-zoom-controls">
            <button
              type="button"
              aria-label="Zoom out console"
              disabled={zoom <= ZOOM_MIN}
              onClick={() => stepZoom(-ZOOM_STEP)}
            >
              −
            </button>
            <button
              type="button"
              aria-label="Reset console zoom to 100%"
              onClick={() => setZoom(1)}
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              aria-label="Zoom in console"
              disabled={zoom >= ZOOM_MAX}
              onClick={() => stepZoom(ZOOM_STEP)}
            >
              +
            </button>
          </div>,
          fsStage
        )}
    </>
  );
}
