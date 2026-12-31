'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { PlayLoadingStage } from './PlayLoadingStage';

/**
 * Instant (0ms) global route-transition indicator.
 * - Triggers immediately on any same-origin internal link click.
 * - Shows a crisp top progress bar on all routes AND an immediate PlayLoadingStage
 *   overlay when navigating into `/play/[gameId]`, without breaking true HTTP 404
 *   status codes on unknown `/play/[gameId]` server requests.
 */
export default function V2NavigationProgress() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routeKey = `${pathname}?${searchParams.toString()}`;
  const [phase, setPhase] = useState<'idle' | 'loading' | 'done'>('idle');
  const [pendingPlay, setPendingPlay] = useState(false);
  const prevRouteRef = useRef(routeKey);
  const timerRef = useRef<number | null>(null);
  const safetyRef = useRef<number | null>(null);

  useEffect(() => {
    const clearTimers = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (safetyRef.current !== null) {
        window.clearTimeout(safetyRef.current);
        safetyRef.current = null;
      }
    };

    const onClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const target = event.target as HTMLElement | null;
      const anchor = target?.closest('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.target && anchor.target !== '_self') return;
      if (anchor.hasAttribute('download')) return;

      let url: URL;
      try {
        url = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) {
        return;
      }

      clearTimers();
      setPhase('loading');
      setPendingPlay(url.pathname.startsWith('/play/') && url.pathname !== '/play/');
      document.documentElement.dataset.sbNavigating = 'true';
      safetyRef.current = window.setTimeout(() => {
        setPhase('idle');
        setPendingPlay(false);
        delete document.documentElement.dataset.sbNavigating;
      }, 9000);
    };

    document.addEventListener('click', onClick, true);
    return () => {
      document.removeEventListener('click', onClick, true);
      clearTimers();
      delete document.documentElement.dataset.sbNavigating;
    };
  }, []);

  useEffect(() => {
    if (prevRouteRef.current === routeKey) return;
    prevRouteRef.current = routeKey;
    delete document.documentElement.dataset.sbNavigating;
    if (safetyRef.current !== null) {
      window.clearTimeout(safetyRef.current);
      safetyRef.current = null;
    }
    const raf = requestAnimationFrame(() => {
      setPendingPlay(false);
      setPhase(current => (current === 'loading' ? 'done' : current));
      timerRef.current = window.setTimeout(() => {
        setPhase('idle');
      }, 240);
    });
    return () => {
      cancelAnimationFrame(raf);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [routeKey]);

  if (phase === 'idle') return null;

  return (
    <>
      <div
        className={`sb-nav-progress is-${phase}`}
        role="progressbar"
        aria-label="Loading page"
        aria-busy={phase === 'loading'}
      >
        <span className="sb-nav-progress-bar" />
      </div>
      {phase === 'loading' && pendingPlay && (
        <div className="sb-nav-play-overlay" role="status" aria-live="polite">
          <PlayLoadingStage title="Loading cartridge…" statusText="Preparing handheld runtime…" />
        </div>
      )}
    </>
  );
}
