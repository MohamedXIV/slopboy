export default function DevicesLoading() {
  return (
    <main className="sb-route-skeleton" aria-busy="true" aria-label="Loading handheld devices">
      <div className="sb-skel-block" style={{ height: 96 }} />
      <div className="sb-skel-block" style={{ height: 420 }} />
      <div className="sb-skel-grid">
        <div className="sb-skel-card" style={{ height: 190 }} />
        <div className="sb-skel-card" style={{ height: 190 }} />
        <div className="sb-skel-card" style={{ height: 190 }} />
        <div className="sb-skel-card" style={{ height: 190 }} />
      </div>
    </main>
  );
}
