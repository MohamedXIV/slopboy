'use client';
import {useEffect,useState} from 'react';
import {Alert,Button,Card,Chip,Spinner} from '@heroui/react';
import {V2ActionLink} from '../v2/V2RouteControls';
import GameManagementForm from './GameManagementForm';

interface Game {
  id:string;title:string;tagline:string|null;description:string|null;
  genre:string;status:string;visibility:string;
  revision_number:number|null;revision_status:string|null;
}

export default function PlatformGames(){
  const [games,setGames]=useState<Game[]>([]),[status,setStatus]=useState('Loading…');
  const [editing,setEditing]=useState<string|null>(null),[creating,setCreating]=useState(false);
  useEffect(()=>{
    let active=true;
    fetch('/api/manage/games',{cache:'no-store'}).then(async response=>{
      if(!response.ok)throw Error('Platform games unavailable or access denied');
      return response.json();
    }).then(data=>{
      if(active){setGames(data.games);setStatus('');}
    }).catch(()=>{
      if(active)setStatus('Platform games unavailable or access denied');
    });
    return()=>{active=false;};
  },[]);

  return <main className="mx-auto w-full max-w-3xl px-4 py-12 flex flex-col gap-6">
    <header className="flex flex-wrap items-end justify-between gap-4 border-b border-separator pb-5">
      <div>
        <p className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-accent">Slopboy · Admin</p>
        <h1 className="mt-2 text-3xl sm:text-4xl font-normal tracking-tight">Platform Games</h1>
        <p className="mt-1 text-sm text-muted">Slopboy-owned games managed by authorized administrators.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {!status&&<Button size="sm" variant={creating?'secondary':'primary'} onPress={()=>setCreating(!creating)}>
          {creating?'Close form':'New platform game'}
        </Button>}
        <V2ActionLink href="/dashboard" variant="secondary" size="sm">Dashboard</V2ActionLink>
      </div>
    </header>

    {status==='Loading…'&&<Card>
      <Card.Content className="p-6 flex flex-row items-center gap-3">
        <Spinner size="sm"/><span role="status" className="text-sm text-muted">{status}</span>
      </Card.Content>
    </Card>}

    {status&&status!=='Loading…'&&<Alert status="warning">
      <Alert.Indicator/>
      <Alert.Content>
        <Alert.Description><span role="status">{status}</span></Alert.Description>
      </Alert.Content>
    </Alert>}

    {!status&&<>
      {creating&&<GameManagementForm platform/>}
      <Card>
        <Card.Header className="p-6 pb-3 border-b border-separator flex flex-row items-center justify-between gap-2">
          <Card.Title className="text-xl font-normal">Managed catalog</Card.Title>
          <span className="font-mono text-xs text-muted">{games.length} games</span>
        </Card.Header>
        <Card.Content className="p-6">
          {games.length===0?<p className="text-sm text-muted">No platform games found.</p>:
            <ul className="flex flex-col divide-y divide-border">
              {games.map(game=><li key={game.id} className="py-4 first:pt-0 last:pb-0 flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-base font-semibold">{game.title}</strong>
                    <Chip variant="secondary">{game.status}</Chip>
                    <Chip variant="soft" color={game.visibility==='public'?'success':'accent'}>{game.visibility}</Chip>
                  </div>
                  <Button size="sm" variant="secondary" onPress={()=>setEditing(editing===game.id?null:game.id)}>
                    {editing===game.id?'Close':'Edit'}
                  </Button>
                </div>
                <p className="font-mono text-xs text-muted">
                  {game.revision_number?`Revision ${game.revision_number} · ${game.revision_status}`:'No revisions'}
                </p>
                {editing===game.id&&<div className="pt-2">
                  <GameManagementForm key={game.id} gameId={game.id} platform existing={{
                    title:game.title,tagline:game.tagline??'',description:game.description??'',genre:game.genre
                  }}/>
                </div>}
              </li>)}
            </ul>}
        </Card.Content>
      </Card>
    </>}
  </main>;
}
