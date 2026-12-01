import {V2ActionLink} from '../../components/v2/V2RouteControls';
import './status-pages.css';

export default function ModernNotFound() {
  return (
    <main className="sb-status-page">
      <div className="sb-status-shell">
        <div className="sb-mini-console" aria-hidden="true">
          <div className="sb-mini-console-top">
            <span>SLOPBOY · 1000</span>
            <span>ERR 404</span>
          </div>
          <div className="sb-mini-bezel">
            <div className="sb-mini-lcd">
              <strong>NO CART_</strong>
              <small>SLOT EMPTY · 404</small>
            </div>
          </div>
        </div>
        <p className="sb-status-kicker">ERROR 404 · CARTRIDGE NOT FOUND</p>
        <h1>This slot is <em>empty.</em></h1>
        <p className="sb-status-copy">
          The page or cartridge you looked for isn&apos;t here. It may be private, moved, or not published yet.
        </p>
        <div className="sb-status-actions">
          <V2ActionLink href="/library" variant="primary" size="md">
            Open game library <span aria-hidden="true">↗</span>
          </V2ActionLink>
          <V2ActionLink href="/" variant="secondary" size="md">
            Back to home
          </V2ActionLink>
        </div>
      </div>
    </main>
  );
}
