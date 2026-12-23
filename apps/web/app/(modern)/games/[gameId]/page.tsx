import {Card,Chip} from '@heroui/react';
import {notFound} from 'next/navigation';
import {isGameUuid} from '@slopboy/catalog';
import {currentSubject} from '../../../../lib/auth/server';
import {readPlayableGame} from '../../../../server/playable-catalog';
import {readVisibleCatalogGame,catalogDatabaseConfigured} from '../../../../server/catalog-data';
import {V2ActionLink} from '../../../../components/v2/V2RouteControls';
import GameCommunityPanel from '../../../../components/games/GameCommunityPanel';

export const dynamic='force-dynamic';
export const runtime='nodejs';
export const metadata={title:'Game details · Slopboy',robots:{index:false,follow:false}};

/** Metadata only. No arbitrary build or draft is executed on this route. */
export default async function GameDetails({params}:{params:Promise<{gameId:string}>}){
  const {gameId}=await params;
  if(!isGameUuid(gameId))notFound();
  if(!catalogDatabaseConfigured())return <main className="mx-auto max-w-2xl px-4 py-12">
    <Card>
      <Card.Header className="p-6 pb-2">
        <Card.Title className="text-2xl font-normal">Catalog unavailable</Card.Title>
        <Card.Description>Database-backed game details are not configured here.</Card.Description>
      </Card.Header>
      <Card.Footer className="p-6 pt-3">
        <V2ActionLink href="/library" variant="secondary" size="sm">Back to cartridges</V2ActionLink>
      </Card.Footer>
    </Card>
  </main>;
  const session=await currentSubject();
  let game;
  try{game=await readVisibleCatalogGame(gameId,session?.emailVerified?session.id:null);}
  catch{return <main className="mx-auto max-w-2xl px-4 py-12"><h1 className="text-2xl font-normal">Catalog unavailable</h1><p className="mt-2 text-sm text-muted">Please try again later.</p></main>;}
  if(!game)notFound();
  const playable=await readPlayableGame(gameId).catch(()=>null);
  return <main className="mx-auto max-w-2xl px-4 py-12">
    <Card>
      <Card.Header className="p-6 pb-4 border-b border-separator flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Chip variant="secondary">{game.genre}</Chip>
          <Chip variant="secondary">{game.status}</Chip>
          <Chip variant="soft" color={game.visibility==='public'?'success':'accent'}>{game.visibility}</Chip>
          {game.ownerKind==='platform'&&<Chip variant="soft" color="accent">Slopboy-owned</Chip>}
          {game.isOwner&&<Chip variant="soft" color="accent">Your game</Chip>}
          {!game.isOwner&&game.accessGrant&&<Chip variant="soft" color="accent">{`Shared · ${game.accessGrant}`}</Chip>}
        </div>
        <div>
          <Card.Title className="text-3xl font-normal tracking-tight">{game.title}</Card.Title>
          <Card.Description className="mt-1">{game.tagline??'Game metadata'}</Card.Description>
        </div>
      </Card.Header>
      <Card.Content className="p-6 flex flex-col gap-4">
        <p className="text-[15px] leading-relaxed">{game.description??'No description yet.'}</p>
        <div className="border-t border-separator pt-4 flex flex-col gap-1.5">
          <p className="font-mono text-xs text-muted">
            {game.revisionId?(game.isOwner?'Latest revision: ':'Published revision: ')+game.revisionId+(game.revisionStatus?' · '+game.revisionStatus:''):'No revision available'}
          </p>
          <p className="text-xs text-muted">No executable draft or unreviewed cartridge is loaded on this page.</p>
        </div>
      </Card.Content>
      <Card.Footer className="p-6 pt-2 flex flex-wrap items-center gap-2.5">
        {playable&&<V2ActionLink href={`/play/${playable.gameId}`} variant="primary" size="md">Play ↗</V2ActionLink>}
        <V2ActionLink href="/library" variant="secondary" size="md">Back to cartridges</V2ActionLink>
      </Card.Footer>
    </Card>
    <GameCommunityPanel
      gameId={game.id}
      isOwner={game.isOwner}
      signedIn={Boolean(session?.emailVerified)}
    />
  </main>;
}
