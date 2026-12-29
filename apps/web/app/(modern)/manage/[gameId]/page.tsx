import GameManagementForm from '../../../../components/auth/GameManagementForm';
import {V2ActionLink} from '../../../../components/v2/V2RouteControls';
import {
  CartridgeIcon,
  FolderIcon,
  GamepadIcon,
  HistoryIcon,
  PlayIcon,
  SlidersIcon,
} from '../../../../components/auth/DashboardIcons';
import '../../../../components/auth/dashboard-studio.css';

export default async function ManageGame({params}: {params: Promise<{gameId: string}>}) {
  const {gameId} = await params;
  const encodedId = encodeURIComponent(gameId);

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:py-10 flex flex-col gap-7">
      <header className="sb-studio-hero p-6 sm:p-7 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1.5">
          <p className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-accent">
            <SlidersIcon /> Slopboy Studio · Cartridge Workbench
          </p>
          <h1 className="text-2xl sm:text-3xl font-medium tracking-tight">Manage Cartridge</h1>
          <p className="text-sm text-muted max-w-xl">
            Customize your cartridge label and metadata, validate source code, share privately with friends, and prepare releases.
          </p>
        </div>

        <nav className="flex flex-wrap items-center gap-2 shrink-0" aria-label="Game management navigation">
          <V2ActionLink href="/dashboard" variant="secondary" size="sm">
            <span className="inline-flex items-center gap-1.5">
              <CartridgeIcon /> ← Studio
            </span>
          </V2ActionLink>
          <V2ActionLink href={`/manage/${encodedId}/preview`} variant="primary" size="sm">
            <span className="inline-flex items-center gap-1.5">
              <PlayIcon /> Play preview
            </span>
          </V2ActionLink>
          <V2ActionLink href={`/manage/${encodedId}/history`} variant="outline" size="sm">
            <span className="inline-flex items-center gap-1.5">
              <HistoryIcon /> History
            </span>
          </V2ActionLink>
          {process.env.STAGED_ARTIFACTS_ENABLED === '1' && (
            <V2ActionLink href={`/manage/${encodedId}/artifacts`} variant="outline" size="sm">
              <span className="inline-flex items-center gap-1.5">
                <FolderIcon /> Files
              </span>
            </V2ActionLink>
          )}
          <V2ActionLink href={`/games/${encodedId}`} variant="ghost" size="sm">
            <span className="inline-flex items-center gap-1.5">
              <GamepadIcon /> Game page ↗
            </span>
          </V2ActionLink>
        </nav>
      </header>

      <GameManagementForm gameId={gameId} />
    </main>
  );
}
