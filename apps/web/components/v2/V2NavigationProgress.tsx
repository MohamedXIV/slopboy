'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

/**
 * Instant (0ms) global route-transition indicator.
 * Triggers immediately on any same-origin internal link click and completes smoothly
 * as soon as Next.js commits the new pathname/searchParams.
 */
export default function V2NavigationProgress() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routeKey = `${pathname}?${searchParams.toString()}`;
  const [phase, setPhase] = useState<'idle' | 'loading' | 'done'>('idle');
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
      // Ignore pure hash jumps or clicks to the exact current URL
      if (url.pathname === window.location.pathname && url.search === window.location.search) {
        return;
      }

      clearTimers();
      setPhase('loading');
      document.documentElement.dataset.sbNavigating = 'true';
      // Safety auto-clear if a navigation is cancelled or intercepted
      safetyRef.current = window.setTimeout(() => {
        setPhase('idle');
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
    <div
      className={`sb-nav-progress is-${phase}`}
      role="progressbar"
      aria-label="Loading page"
      aria-busy={phase === 'loading'}
    >
      <span className="sb-nav-progress-bar" />
    </div>
  );
}
