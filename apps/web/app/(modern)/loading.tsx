import {Spinner} from '@heroui/react';
import './status-pages.css';

export default function ModernLoading() {
  return (
    <main className="sb-status-page" aria-busy="true">
      <div className="sb-status-shell">
        <p className="sb-status-kicker">SLOPBOY · 2.0</p>
        <Spinner size="md" />
        <p className="sb-status-copy" role="status">Loading…</p>
      </div>
    </main>
  );
}
