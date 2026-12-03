'use client';

import {Button} from '@heroui/react';
import {V2ActionLink} from '../../components/v2/V2RouteControls';
import './status-pages.css';

export default function ModernError({
  error,
  reset,
}: {
  error: Error & {digest?: string};
  reset: () => void;
}) {
  return (
    <main className="sb-status-page">
      <div className="sb-status-shell">
        <div className="sb-mini-console" aria-hidden="true">
          <div className="sb-mini-console-top">
            <span>SLOPBOY · 1000</span>
            <span>SYS ERR</span>
          </div>
          <div className="sb-mini-bezel">
            <div className="sb-mini-lcd">
              <strong>GLITCH_</strong>
              <small>RUNTIME FAULT</small>
            </div>
          </div>
        </div>
        <p className="sb-status-kicker">SYSTEM INTERRUPT · UNEXPECTED ERROR</p>
        <h1>
          Something hit a <em>glitch.</em>
        </h1>
        <p className="sb-status-copy">
          This view ran into an unexpected error before it could finish loading. You can retry the
          screen or head back to your library.
        </p>
        {error.digest && (
          <p className="font-mono text-xs text-muted">REF · {error.digest}</p>
        )}
        <div className="sb-status-actions">
          <Button type="button" variant="primary" size="md" onPress={reset}>
            Try again
          </Button>
          <V2ActionLink href="/library" variant="secondary" size="md">
            Open game library <span aria-hidden="true">↗</span>
          </V2ActionLink>
          <V2ActionLink href="/" variant="ghost" size="md">
            Back to home
          </V2ActionLink>
        </div>
      </div>
    </main>
  );
}
