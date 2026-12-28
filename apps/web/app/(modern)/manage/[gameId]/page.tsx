import GameManagementForm from '../../../../components/auth/GameManagementForm';
import {V2ActionLink} from '../../../../components/v2/V2RouteControls';

export default async function ManageGame({params}: {params: Promise<{gameId: string}>}) {
  const {gameId} = await params;
  const encodedId = encodeURIComponent(gameId);

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-10 sm:py-12 flex flex-col gap-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between border-b border-separator pb-5">
        <div className="space-y-1">
          <p className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-accent">
            Slopboy · Game Management
          </p>
          <h1 className="text-2xl sm:text-3xl font-normal tracking-tight">Manage Game</h1>
          <p className="text-sm text-muted">
            Edit draft metadata, validate source code, share privately with friends, and submit for review.
          </p>
        </div>

        <nav className="flex flex-wrap items-center gap-2" aria-label="Game management navigation">
          <V2ActionLink href="/dashboard" variant="secondary" size="sm">
            ← My Games
          </V2ActionLink>
          <V2ActionLink href={`/manage/${encodedId}/preview`} variant="primary" size="sm">
            Play preview
          </V2ActionLink>
          <V2ActionLink href={`/manage/${encodedId}/history`} variant="outline" size="sm">
            Source history
          </V2ActionLink>
          {process.env.STAGED_ARTIFACTS_ENABLED === '1' && (
            <V2ActionLink href={`/manage/${encodedId}/artifacts`} variant="outline" size="sm">
              Project files
            </V2ActionLink>
          )}
          <V2ActionLink href={`/games/${encodedId}`} variant="ghost" size="sm">
            Game page ↗
          </V2ActionLink>
        </nav>
      </header>

      <GameManagementForm gameId={gameId} />
    </main>
  );
}
