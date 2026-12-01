import '../../app/(modern)/status-pages.css';

export function PlayLoadingStage({
  title = 'Preparing handheld…',
  statusText = 'Opening local saves…',
}: {
  title?: string;
  statusText?: string;
}) {
  return (
    <main className="sb-status-page" aria-busy="true">
      <div className="sb-status-shell">
        <div className="sb-mini-console" aria-hidden="true">
          <div className="sb-mini-console-top">
            <span>SLOPBOY · 1000</span>
            <i className="sb-mini-led" />
          </div>
          <div className="sb-mini-bezel">
            <div className="sb-mini-lcd">
              <strong>SLOPBOY</strong>
              <small>INSERTING CARTRIDGE</small>
              <span className="sb-mini-progress"><i /></span>
            </div>
          </div>
        </div>
        <p className="sb-status-kicker">GEN 01 · POCKET RUNTIME</p>
        <h1>{title}</h1>
        <p className="sb-status-copy" role="status">{statusText}</p>
      </div>
    </main>
  );
}
