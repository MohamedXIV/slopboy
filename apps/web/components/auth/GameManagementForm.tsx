'use client';
import {useEffect,useState,type FormEvent} from 'react';
import {useRouter} from 'next/navigation';
import {Alert,Button,Card,Chip,Input,Label,ListBox,Select,Spinner,TextArea,TextField} from '@heroui/react';
import PrivateSourceForm from './PrivateSourceForm';
import GameSharingAndStatsPanel from './GameSharingAndStatsPanel';

type Metadata={title:string;tagline:string;description:string;genre:string};
const initial:Metadata={title:'',tagline:'',description:'',genre:'Other'};
const GENRES=['Arcade','Shooter','Puzzle','Action','Adventure','Strategy','Other'] as const;

export default function GameManagementForm({gameId,platform=false,existing}:{gameId?:string;platform?:boolean;existing?:Metadata}){
  const router=useRouter();
  const [fields,setFields]=useState<Metadata>(existing??initial);
  const [loading,setLoading]=useState(Boolean(gameId&&!existing));
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const [revisions,setRevisions]=useState<{id:string;number:number;status:string}[]>([]);
  useEffect(()=>{
    if(!gameId)return;
    const controller=new AbortController();
    fetch('/api/manage/games/'+encodeURIComponent(gameId),{cache:'no-store',signal:controller.signal})
      .then(async response=>{if(!response.ok)throw Error('Game unavailable');return response.json();})
      .then(({game})=>{setRevisions(game.revisions);setFields({title:game.title,tagline:game.tagline??'',description:game.description??'',genre:game.genre});setLoading(false);})
      .catch(()=>{if(!controller.signal.aborted){setError('Game unavailable');setLoading(false);}});
    return()=>controller.abort();
  },[gameId,existing]);
  async function submit(event:FormEvent){
    event.preventDefault();if(busy)return;setBusy(true);setError('');
    try{
      const response=await fetch(gameId?'/api/manage/games/'+encodeURIComponent(gameId):'/api/manage/games',{
        method:gameId?'PATCH':'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(gameId?fields:{metadata:fields,platform})});
      if(!response.ok)throw Error('Unable to save the game. Check your permissions and try again.');
      const data=await response.json();
      if(platform)window.location.reload();
      else{router.push('/games/'+data.game.id);router.refresh();}
    }catch(e){setError(e instanceof Error?e.message:'Unable to save game');}finally{setBusy(false);}
  }
  if(loading)return <Card><Card.Content className="p-6 flex flex-row items-center gap-3"><Spinner size="sm"/><p className="text-sm text-muted">Loading game…</p></Card.Content></Card>;
  if(error==='Game unavailable')return <Alert status="danger"><Alert.Indicator/><Alert.Content><Alert.Description><span role="alert">{error}</span></Alert.Description></Alert.Content></Alert>;

  return <div className="flex flex-col gap-6">
    <Card>
      <Card.Header className="p-6 pb-4 border-b border-separator">
        <Card.Title className="text-2xl font-normal">{gameId?'Edit game metadata':'Create private game'}</Card.Title>
        <Card.Description>Only private draft metadata can be edited. Reviewed releases require a separate review; unreviewed drafts cannot be played.</Card.Description>
      </Card.Header>
      <Card.Content className="p-6 flex flex-col gap-6">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <TextField isRequired><Label>Title</Label><Input value={fields.title} maxLength={80} onChange={e=>setFields({...fields,title:e.target.value})}/></TextField>
          <TextField><Label>Tagline</Label><Input value={fields.tagline} maxLength={160} onChange={e=>setFields({...fields,tagline:e.target.value})}/></TextField>
          <TextField><Label>Description</Label><TextArea rows={3} value={fields.description} maxLength={2000} onChange={e=>setFields({...fields,description:e.target.value})}/></TextField>
          <Select fullWidth value={fields.genre} onChange={value=>{if(value)setFields({...fields,genre:String(value)});}}>
            <Label>Genre</Label>
            <Select.Trigger><Select.Value/><Select.Indicator/></Select.Trigger>
            <Select.Popover><ListBox>
              {GENRES.map(genre=><ListBox.Item key={genre} id={genre} textValue={genre}>{genre}</ListBox.Item>)}
            </ListBox></Select.Popover>
          </Select>
          {error&&<Alert status="danger"><Alert.Indicator/><Alert.Content><Alert.Description><span role="alert">{error}</span></Alert.Description></Alert.Content></Alert>}
          <div className="pt-1">
            <Button type="submit" variant="primary" isPending={busy} isDisabled={busy}>{gameId?'Save changes':'Create game'}</Button>
          </div>
        </form>

        {gameId&&<section className="border-t border-separator pt-5 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-normal">Revisions</h2>
            <span className="font-mono text-xs text-muted">{revisions.length} total</span>
          </div>
          {revisions.length===0?<p className="text-sm text-muted">No revisions yet.</p>:
            <ul className="divide-y divide-border">{revisions.map(revision=>(
              <li key={revision.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                <div className="flex items-center gap-2">
                  <span className="font-semibold">Revision {revision.number}</span>
                  <Chip variant="secondary">{revision.status}</Chip>
                </div>
                <code className="font-mono text-xs text-muted">{revision.id}</code>
              </li>
            ))}</ul>}
        </section>}
      </Card.Content>
    </Card>
    {gameId&&<PrivateSourceForm gameId={gameId}/>}
    {gameId&&!platform&&<GameSharingAndStatsPanel gameId={gameId}/>}
  </div>;
}
