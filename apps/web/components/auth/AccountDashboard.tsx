'use client';

import {useCallback,useEffect,useRef,useState} from 'react';
import {useRouter} from 'next/navigation';
import {Alert,Card,Chip,Spinner} from '@heroui/react';
import {V2ActionLink,V2TextLink} from '../v2/V2RouteControls';
import SignOutButton from './SignOutButton';
import ActivateProfileButton from './ActivateProfileButton';

type User={id:string;email:string;displayName:string;emailVerified:boolean};
type Profile={id:string;displayName:string;role:'player'|'creator'|'admin'|'system'};
type Revision={
  id:string;revisionNumber:number;releaseVersion:string|null;
  status:string;engineId:string;engineVersion:string;
};
type Game={id:string;title:string;status:string;visibility:string;latestRevision:Revision|null;sourceDraft:{savedAt:string;validated:boolean}|null};
type SharedGame={id:string;title:string;genre:string;status:string;visibility:string;ownerName:string;grantType:string;expiresAt:string|null};
type Account={user:User;profile:Profile|null};

export default function AccountDashboard({trustedPreviewEnabled}:{trustedPreviewEnabled:boolean}){
  const router=useRouter();
  const [account,setAccount]=useState<Account|null>(null);
  const [games,setGames]=useState<readonly Game[]>([]);
  const [sharedGames,setSharedGames]=useState<readonly SharedGame[]>([]);
  const [status,setStatus]=useState<'loading'|'ready'|'unavailable'>('loading');
  const [error,setError]=useState('');
  const generation=useRef(0);
  const refresh=useCallback(async()=>{
    const current=++generation.current;
    setStatus('loading');setError('');
    try{
      const me=await fetch('/api/account/me',{credentials:'same-origin',cache:'no-store'});
      if(current!==generation.current)return;
      if(me.status===401){router.replace('/auth/sign-in');return;}
      if(me.status===503){
        const problem=await me.json().catch(()=>null) as {error?:string}|null;
        if(current!==generation.current)return;
        if(problem?.error==='AUTH_NOT_CONFIGURED'){
          router.replace('/auth/sign-in');
          return;
        }
      }
      if(!me.ok){setStatus('unavailable');return;}
      const data=await me.json() as Account;
      if(current!==generation.current)return;
      if(!data?.user || typeof data.user.id!=='string'){setStatus('unavailable');return;}
      setAccount(data);
      if(data.profile && data.user.emailVerified){
        const [response,sharedResponse]=await Promise.all([
          fetch('/api/account/games',{credentials:'same-origin',cache:'no-store'}),
          fetch('/api/account/shared-games',{credentials:'same-origin',cache:'no-store'}).catch(()=>null),
        ]);
        if(current!==generation.current)return;
        if(!response.ok){setError('Private game library is temporarily unavailable.');setGames([]);}
        else{
          const catalog=await response.json() as {games:Game[]};
          if(current!==generation.current)return;
          setGames(Array.isArray(catalog.games)?catalog.games:[]);
        }
        if(sharedResponse&&sharedResponse.ok){
          const shared=await sharedResponse.json() as {games:SharedGame[]};
          if(current===generation.current)setSharedGames(Array.isArray(shared.games)?shared.games:[]);
        }else if(current===generation.current){
          setSharedGames([]);
        }
      }else{setGames([]);setSharedGames([]);}
      setStatus('ready');
    }catch{
      if(current===generation.current)setStatus('unavailable');
    }
  },[router]);
  useEffect(()=>{
    let active=true;
    queueMicrotask(()=>{if(active)void refresh();});
    const ref=generation;
    return()=>{active=false;ref.current++;};
  },[refresh]);

  if(status==='loading')return <main className="mx-auto w-full max-w-3xl px-4 py-12">
    <Card>
      <Card.Content className="flex flex-row items-center gap-3 p-6">
        <Spinner size="sm"/>
        <p role="status" className="text-sm text-muted">Checking your private account…</p>
      </Card.Content>
    </Card>
  </main>;

  if(status==='unavailable'||!account)return <main className="mx-auto w-full max-w-3xl px-4 py-12">
    <Card>
      <Card.Header className="p-6 pb-2">
        <Card.Title className="text-2xl font-normal">Account service unavailable</Card.Title>
        <Card.Description>Sign-in or private storage could not be verified.</Card.Description>
      </Card.Header>
      <Card.Content className="p-6 pt-3">
        <Alert status="warning">
          <Alert.Indicator/>
          <Alert.Content>
            <Alert.Title>Guest saves stay local</Alert.Title>
            <Alert.Description>Your local saves are still on this device.</Alert.Description>
          </Alert.Content>
        </Alert>
      </Card.Content>
      <Card.Footer className="p-6 pt-0">
        <V2ActionLink href="/library" variant="secondary" size="sm">Open guest library ↗</V2ActionLink>
      </Card.Footer>
    </Card>
  </main>;

  const {user,profile}=account;
  return <main className="mx-auto w-full max-w-3xl px-4 py-12 flex flex-col gap-6">
    <header className="flex flex-wrap items-end justify-between gap-4 border-b border-separator pb-5">
      <div>
        <p className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-accent">Slopboy · Private account</p>
        <h1 className="mt-2 text-3xl sm:text-4xl font-normal tracking-tight">Hello, {user.displayName}</h1>
        <p className="mt-1 text-sm text-muted">Signed in as {user.email}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {profile&&<Chip color="accent" variant="soft">{profile.role}</Chip>}
        <SignOutButton/>
      </div>
    </header>

    {!user.emailVerified&&<Alert status="warning">
      <Alert.Indicator/>
      <Alert.Content>
        <Alert.Title>Verify your email</Alert.Title>
        <Alert.Description>Email verification is required before creator features.</Alert.Description>
      </Alert.Content>
    </Alert>}

    {user.emailVerified&&!profile&&<Card>
      <Card.Header className="p-6 pb-2">
        <Card.Title className="text-xl font-normal">Finish setting up your account</Card.Title>
        <Card.Description>No guest saves will be uploaded automatically.</Card.Description>
      </Card.Header>
      <Card.Content className="p-6 pt-3">
        <ActivateProfileButton onActivated={()=>void refresh()}/>
      </Card.Content>
    </Card>}

    {user.emailVerified&&profile&&<Card>
      <Card.Header className="p-6 pb-3 flex flex-row flex-wrap items-center justify-between gap-3 border-b border-separator">
        <div>
          <Card.Title className="text-xl font-normal">My Games</Card.Title>
          <Card.Description>Only games owned by your verified account are listed.</Card.Description>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <V2ActionLink href="/manage/new" variant="primary" size="sm">Create a private game ↗</V2ActionLink>
          {profile.role==='admin'&&<V2ActionLink href="/admin" variant="secondary" size="sm">Admin console</V2ActionLink>}
        </div>
      </Card.Header>
      <Card.Content className="p-6 flex flex-col gap-4">
        {error&&<Alert status="danger">
          <Alert.Indicator/>
          <Alert.Content>
            <Alert.Title>Library unavailable</Alert.Title>
            <Alert.Description>{error}</Alert.Description>
          </Alert.Content>
        </Alert>}
        {games.length===0?<p className="text-sm text-muted">No games have been created for this account yet.</p>:
          <ul className="flex flex-col divide-y divide-border">
            {games.map(game=><li key={game.id} className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <V2TextLink href={`/games/${game.id}`} className="font-semibold text-base">{game.title}</V2TextLink>
                  <Chip variant="secondary">{game.status}</Chip>
                  <Chip variant="soft" color={game.visibility==='public'?'success':'accent'}>{game.visibility}</Chip>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <V2ActionLink href={`/manage/${game.id}`} variant="secondary" size="sm">Manage</V2ActionLink>
                  {game.sourceDraft&&<V2ActionLink href={`/manage/${game.id}/history`} variant="outline" size="sm">Source history</V2ActionLink>}
                  {trustedPreviewEnabled && game.visibility==='private' && game.status==='draft' &&
                    <V2ActionLink href={`/manage/${game.id}/preview`} variant="outline" size="sm">Preview demo</V2ActionLink>}
                </div>
              </div>
              {game.sourceDraft && <p className="text-xs text-muted">
                Saved <time dateTime={game.sourceDraft.savedAt}>
                  {new Date(game.sourceDraft.savedAt).toLocaleString()}
                </time> · {game.sourceDraft.validated ? 'Source validation passed' : 'Source not validated'}
                {' · Private draft preview unavailable'}
              </p>}
              {trustedPreviewEnabled && game.visibility==='private' && game.status==='draft' &&
                <p className="text-xs text-muted">Preview demo runs the built-in game.</p>}
              <p className="font-mono text-xs text-muted">
                {game.latestRevision
                  ? `Revision ${game.latestRevision.revisionNumber}${game.latestRevision.releaseVersion
                    ? ' · '+game.latestRevision.releaseVersion : ''} · ${game.latestRevision.status} · ${game.latestRevision.engineId} ${game.latestRevision.engineVersion}`
                  : 'No cartridge revisions yet'}
              </p>
            </li>)}
          </ul>}
        <p className="text-xs text-muted pt-2 border-t border-separator">
          New games are private drafts; untrusted game previews are not enabled yet.
        </p>
      </Card.Content>
    </Card>}

    {user.emailVerified&&profile&&<Card>
      <Card.Header className="p-6 pb-3 flex flex-row flex-wrap items-center justify-between gap-2 border-b border-separator">
        <div>
          <Card.Title className="text-xl font-normal">Shared with me</Card.Title>
          <Card.Description>Private games friends explicitly granted your account access to.</Card.Description>
        </div>
        <span className="font-mono text-xs text-muted">{sharedGames.length} shared</span>
      </Card.Header>
      <Card.Content className="p-6">
        {sharedGames.length===0?<p className="text-sm text-muted">No private games have been shared with your account yet.</p>:
          <ul className="flex flex-col divide-y divide-border">
            {sharedGames.map(item=><li key={item.id} className="flex flex-col gap-1.5 py-4 first:pt-0 last:pb-0 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <V2TextLink href={`/games/${item.id}`} className="font-semibold text-base">{item.title}</V2TextLink>
                  <Chip variant="secondary">{item.genre}</Chip>
                  <Chip variant="soft" color="accent">{item.grantType}</Chip>
                </div>
                <V2ActionLink href={`/games/${item.id}`} variant="secondary" size="sm">View details</V2ActionLink>
              </div>
              <p className="font-mono text-xs text-muted">
                Shared by {item.ownerName}
                {item.expiresAt?` · Expires ${new Date(item.expiresAt).toLocaleDateString()}`:''}
              </p>
            </li>)}
          </ul>}
      </Card.Content>
    </Card>}

    <footer className="flex flex-wrap items-center justify-between gap-3 pt-2 text-xs text-muted">
      <span>Local guest saves and offline cartridges are never silently imported or deleted.</span>
      <V2ActionLink href="/library" variant="secondary" size="sm">Continue playing ↗</V2ActionLink>
    </footer>
  </main>;
}
