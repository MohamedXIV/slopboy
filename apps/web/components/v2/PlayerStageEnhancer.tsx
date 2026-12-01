'use client';

import {useEffect,useState} from 'react';
import {createPortal} from 'react-dom';
import dynamic from 'next/dynamic';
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

function dispatchSelectKey(type: 'keydown' | 'keyup') {
  window.dispatchEvent(new KeyboardEvent(type, {key: 'Backspace', code: 'Backspace', bubbles: true}));
}

/**
 * Enhances V2DevicePlayer without altering game runtime isolation:
 * - Adds a SELECT touch button alongside START in Game-only mode.
 * - Adds player-controlled Zoom controls in Fullscreen Console view.
 * - Adds an optional 3D view toggle in the control bar (between Fullscreen & Restart,
 *   keeping Restart as the sole match for `.v2-controlbar button:last-child`).
 */
export default function PlayerStageEnhancer() {
  const [facepad, setFacepad] = useState<HTMLElement | null>(null);
  const [selectHeld, setSelectHeld] = useState(false);
  const [fsStage, setFsStage] = useState<HTMLElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [controlSlot, setControlSlot] = useState<HTMLElement | null>(null);
  const [controlBar, setControlBar] = useState<HTMLElement | null>(null);
  const [stageEl, setStageEl] = useState<HTMLElement | null>(null);
  const [is3D, setIs3D] = useState(false);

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

      // Automatically exit 3D view if user switches into Game-only mode
      if (stage?.classList.contains('v2-game-mode')) {
        setIs3D(false);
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
    if (is3D) {
      stageEl.classList.add('v2-3d-active');
    } else {
      stageEl.classList.remove('v2-3d-active');
    }
    return () => {
      stageEl.classList.remove('v2-3d-active');
    };
  }, [stageEl, is3D]);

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

  return (
    <>
      {controlSlot &&
        createPortal(
          <>
            <button
              type="button"
              className={is3D ? 'is-active' : ''}
              aria-pressed={is3D}
              data-testid="toggle-3d-view"
              onClick={() => {
                // If currently in Game-only mode, switch back to console view first
                if (!is3D && stageEl?.classList.contains('v2-game-mode') && controlBar) {
                  const modeBtn = controlBar.querySelector<HTMLButtonElement>('button');
                  modeBtn?.click();
                }
                setIs3D(v => !v);
              }}
            >
              {is3D ? '▣ 2D Console' : '◇ 3D view'}
            </button>
            {/* Trailing sentinel ensures this button never matches `.v2-controlbar button:last-child` (Restart). */}
            <span hidden aria-hidden="true" />
          </>,
          controlSlot
        )}

      {is3D && stageEl && createPortal(<Slopboy3DStage stageEl={stageEl} />, stageEl)}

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
