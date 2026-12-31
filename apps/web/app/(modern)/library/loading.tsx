export default function LibraryLoading() {
  return (
    <main className="sb-route-skeleton" aria-busy="true" aria-label="Loading library">
      <div className="sb-skel-block" style={{ height: 140 }} />
      <div className="sb-skel-block" style={{ height: 112 }} />
      <div className="sb-skel-grid">
        <div className="sb-skel-card" />
        <div className="sb-skel-card" />
        <div className="sb-skel-card" />
        <div className="sb-skel-card" />
        <div className="sb-skel-card" />
        <div className="sb-skel-card" />
      </div>
    </main>
  );
}
