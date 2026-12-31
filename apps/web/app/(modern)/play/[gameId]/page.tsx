import {notFound} from 'next/navigation';
import {managedCloudEnabled} from '../../../../server/named-cloud-api';
import {readPlayableGame} from '../../../../server/playable-catalog';
import AccountScopedPlayer from '../../../../components/v2/AccountScopedPlayer';
import CompatibilityRedirect from '../../../../components/CompatibilityRedirect';
import {findBundledKaplayGame} from '../../../../components/v2/bundled-kaplay-games';
import V2KaplayDevicePlayer from '../../../../components/v2/V2KaplayDevicePlayer';
import PlayerStageEnhancer from '../../../../components/v2/PlayerStageEnhancer';

/** Dynamic Node SSR: unknown-at-build UUIDs and bundled slugs are resolved on each request. */
export const dynamic='force-dynamic';
export const runtime='nodejs';

export default async function PlayGamePage({params}:{params:Promise<{gameId:string}>}){
  const {gameId}=await params;
  const bundled=findBundledKaplayGame(gameId);
  if(bundled){
    if(gameId!==bundled.id)return <CompatibilityRedirect to={`/play/${bundled.id}`}/>;
    return <>
      <V2KaplayDevicePlayer key={bundled.id} game={bundled}/>
      <PlayerStageEnhancer deviceProfile={bundled.primaryDevice} gameTitle={bundled.title}/>
    </>;
  }
  const game=await readPlayableGame(gameId);
  if(game&&game.gameId!==gameId)return <CompatibilityRedirect to={`/play/${game.gameId}`}/>;
  if(game)return <AccountScopedPlayer key={game.gameId} game={game} managedSyncAvailable={managedCloudEnabled(process.env)}/>;
  notFound();
}
