import GameManagementForm from '../../../../components/auth/GameManagementForm';
import {V2ActionLink} from '../../../../components/v2/V2RouteControls';

export default async function ManageGame({params}:{params:Promise<{gameId:string}>}){
  const {gameId}=await params;
  return <main className="mx-auto w-full max-w-3xl px-4 py-12 flex flex-col gap-6">
    <nav className="flex flex-wrap items-center justify-between gap-3 border-b border-separator pb-4" aria-label="Game management navigation">
      <div className="flex flex-wrap items-center gap-2">
        <V2ActionLink href="/dashboard" variant="secondary" size="sm">Dashboard</V2ActionLink>
        <V2ActionLink href={`/manage/${encodeURIComponent(gameId)}/preview`} variant="primary" size="sm">
          Play preview
        </V2ActionLink>
        <V2ActionLink href={`/manage/${encodeURIComponent(gameId)}/history`} variant="outline" size="sm">
          Source history
        </V2ActionLink>
        {process.env.STAGED_ARTIFACTS_ENABLED === '1' && (
          <V2ActionLink href={`/manage/${encodeURIComponent(gameId)}/artifacts`} variant="outline" size="sm">
            Private project files
          </V2ActionLink>
        )}
      </div>
      <V2ActionLink href={`/games/${encodeURIComponent(gameId)}`} variant="ghost" size="sm">
        View game page ↗
      </V2ActionLink>
    </nav>
    <GameManagementForm gameId={gameId}/>
  </main>;
}
