'use client';

import {useEffect,useState} from 'react';
import {createPortal} from 'react-dom';
import './v2-player-polish.css';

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
 */
export default function PlayerStageEnhancer() {
  const [facepad, setFacepad] = useState<HTMLElement | null>(null);
  const [selectHeld, setSelectHeld] = useState(false);
  const [fsStage, setFsStage] = useState<HTMLElement | null>(null);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    const syncTargets = () => {
      const pad = document.querySelector<HTMLElement>('.v2-game-touch .v2-facepad');
      setFacepad(prev => (prev === pad ? prev : pad));

      const fs = document.fullscreenElement;
      const isConsoleFullscreen =
        fs instanceof HTMLElement &&
        fs.classList.contains('v2-device-stage') &&
        !fs.classList.contains('v2-game-mode');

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
    };
  }, []);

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
