import {NextResponse} from 'next/server';
import {currentSubject} from '@/lib/auth/server';
import {readBoundedJson} from '@/server/bounded-json';
import {delegationOrigin,parseDelegationAction,validDelegationMutation} from '@/server/mcp-delegation-contract';
import {readDelegationDashboard,applyDelegationAction} from '@/server/mcp-delegation-db';

export const dynamic='force-dynamic';
const reply=(data:object,status=200)=>NextResponse.json(data,{status,headers:{
  'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
}});

export async function GET(){
  const origin=delegationOrigin(process.env);
  if(!origin)return reply({error:'NOT_FOUND'},404);
  const actor=await currentSubject();
  if(!actor)return reply({error:'UNAUTHENTICATED'},401);
  if(!actor.emailVerified)return reply({error:'FORBIDDEN'},403);
  try{return reply(await readDelegationDashboard(actor,origin+'/api/mcp/dev'));}
  catch{return reply({error:'DELEGATION_UNAVAILABLE'},503);}
}

export async function POST(request:Request){
  const origin=delegationOrigin(process.env);
  if(!origin)return reply({error:'NOT_FOUND'},404);
  if(!validDelegationMutation(request,origin))return reply({error:'INVALID_ORIGIN'},403);
  const actor=await currentSubject();
  if(!actor)return reply({error:'UNAUTHENTICATED'},401);
  if(!actor.emailVerified)return reply({error:'FORBIDDEN'},403);
  if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')
    return reply({error:'EXPECTED_JSON'},415);
  let raw:unknown;
  try{raw=await readBoundedJson(request,2048);}catch{return reply({error:'INVALID_INPUT'},400);}
  const action=parseDelegationAction(raw);
  if(!action)return reply({error:'INVALID_INPUT'},400);
  try{
    const outcome=await applyDelegationAction(actor,origin+'/api/mcp/dev',action);
    if(outcome==='approved'||outcome==='denied'||outcome==='revoked')return reply({outcome});
    if(outcome==='not_found')return reply({error:'NOT_FOUND'},404);
    if(outcome==='forbidden')return reply({error:'FORBIDDEN'},403);
    if(outcome==='quota')return reply({error:'GRANT_LIMIT'},429);
    return reply({error:'DELEGATION_UNAVAILABLE'},503);
  }catch{return reply({error:'DELEGATION_UNAVAILABLE'},503);}
}
