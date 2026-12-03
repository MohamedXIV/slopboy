'use client';
import {useCallback,useEffect,useState} from 'react';
import type {DelegationAction,DelegationDashboard,DelegationEntry} from '../../server/mcp-delegation-contract';

const endpoint='/api/account/connected-apps';
function Details({entry}:{entry:DelegationEntry}){
  return <dl className="space-y-1 break-all text-sm">
    <dt className="font-medium">OAuth client ID</dt><dd>{entry.clientId}</dd>
    <dt className="font-medium">Issuer</dt><dd>{entry.issuer}</dd>
    <dt className="font-medium">Resource</dt><dd>{entry.resource}</dd>
    <dt className="font-medium">Expires</dt><dd>{entry.expiresAt}</dd>
  </dl>;
}

export default function ConnectedApps(){
  const [data,setData]=useState<DelegationDashboard|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const load=useCallback(async()=>{
    try{
      const response=await fetch(endpoint,{cache:'no-store',credentials:'same-origin'});
      if(!response.ok)throw Error();
      const next=await response.json() as DelegationDashboard;
      if(!Array.isArray(next.pending)||!Array.isArray(next.grants))throw Error();
      setData(next);setError('');
    }catch{setData(null);setError('Could not load permissions. Sign in again or refresh.');}
  },[]);
  useEffect(()=>{
    const controller=new AbortController();
    fetch(endpoint,{cache:'no-store',credentials:'same-origin',signal:controller.signal})
      .then(async response=>{
        if(!response.ok)throw Error();
        const next=await response.json() as DelegationDashboard;
        if(!Array.isArray(next.pending)||!Array.isArray(next.grants))throw Error();
        if(!controller.signal.aborted){setData(next);setError('');}
      })
      .catch(()=>{if(!controller.signal.aborted){setData(null);setError('Could not load permissions. Sign in again or refresh.');}});
    return ()=>controller.abort();
  },[]);
  async function act(action:DelegationAction){
    if(busy)return;
    setBusy(true);setError('');setNotice('');
    try{
      const result=await fetch(endpoint,{method:'POST',credentials:'same-origin',headers:{
        'Content-Type':'application/json','X-Slopboy-Intent':'mcp-delegation',
      },body:JSON.stringify(action)});
      if(!result.ok)throw Error();
      const response=await result.json();
      if(!['approved','denied','revoked'].includes(response.outcome))throw Error();
      setNotice('Permission '+response.outcome+'.');
    }catch{setNotice('');setError('Could not change permission. The request may have expired.');setBusy(false);return;}
    await load();setBusy(false);
  }
  const button='rounded border border-border px-3 py-2 text-sm font-medium disabled:opacity-50';
  return <section className="space-y-6">
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className={button} disabled={busy} onClick={()=>void load()}>Refresh</button>
      {notice&&<p role="status">{notice}</p>}
    </div>
    {error&&<p role="alert">{error}</p>}
    {!data&&!error&&<p role="status">Loading permissions…</p>}
    {data&&<>
      <section className="space-y-3">
        <h2 className="text-xl font-medium">Pending requests</h2>
        {data.pending.length===0&&<p>No pending requests.</p>}
        {data.pending.map(entry=><article key={entry.id} className="space-y-3 rounded border border-border p-4">
          <Details entry={entry}/>
          <p>Allow this client to create private drafts in your account for 30 days. This does not allow editing existing games, publication or deletion. Approve only a request you initiated.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button} disabled={busy} onClick={()=>void act({action:'approve',requestId:entry.id})}>Allow private creation</button>
            <button type="button" className={button} disabled={busy} onClick={()=>void act({action:'deny',requestId:entry.id})}>Deny</button>
          </div>
        </article>)}
      </section>
      <section className="space-y-3">
        <h2 className="text-xl font-medium">Active permissions</h2>
        {data.grants.length===0&&<p>No active creation permissions.</p>}
        {data.grants.map(entry=><article key={entry.id} className="space-y-3 rounded border border-border p-4">
          <Details entry={entry}/>
          <p>Create private games only. Revoking does not delete saved drafts or disconnect read-only OAuth access.</p>
          <button type="button" className={button} disabled={busy} onClick={()=>void act({action:'revoke',grantId:entry.id})}>Revoke creation permission</button>
        </article>)}
      </section>
    </>}
  </section>;
}
