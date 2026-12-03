import {neon} from '@neondatabase/serverless';
import {randomUUID} from 'node:crypto';
import type {Subject} from '../lib/auth/auth-contract';
import {isGameUuid} from '@slopboy/catalog';
import type {DelegationAction,DelegationDashboard,DelegationEntry} from './mcp-delegation-contract';

function database(actor:Subject){
  if(!actor.emailVerified||!isGameUuid(actor.id)||actor.id==='00000000-0000-4000-a000-000000000001')
    throw Error('FORBIDDEN');
  const url=process.env.DATABASE_URL;
  if(!url)throw Error('DATABASE_UNAVAILABLE');
  return neon(url);
}
function decodeRows(rows:Record<string,unknown>[]):DelegationEntry[]{
  return rows.map(row=>{
    if(typeof row.id!=='string'||!isGameUuid(row.id)||typeof row.client_id!=='string'||
       typeof row.issuer!=='string'||typeof row.resource!=='string'||typeof row.expires_at!=='string')
      throw Error('INVALID_DELEGATION_ROW');
    return {id:row.id,clientId:row.client_id,issuer:row.issuer,resource:row.resource,expiresAt:row.expires_at};
  });
}

/** Verified session supplies the account; no account ID comes from the browser. */
export async function readDelegationDashboard(actor:Subject,resource:string):Promise<DelegationDashboard>{
  const db=database(actor);
  const [pending,grants]=await Promise.all([
    db`SELECT r.id,r.client_id,r.issuer,r.resource,r.expires_at::text AS expires_at
      FROM public.mcp_create_requests r JOIN public.users u ON u.id=r.account_id
      WHERE r.account_id=${actor.id}::uuid AND r.resource=${resource} AND u.role<>'system'
      AND r.decided_at IS NULL AND r.expires_at>clock_timestamp()
      ORDER BY r.requested_at DESC LIMIT 5`,
    db`SELECT g.id,g.client_id,g.issuer,g.resource,g.expires_at::text AS expires_at
      FROM public.mcp_create_grants g JOIN public.users u ON u.id=g.account_id
      WHERE g.account_id=${actor.id}::uuid AND g.resource=${resource} AND u.role<>'system'
      AND g.revoked_at IS NULL AND g.expires_at>clock_timestamp()
      ORDER BY g.granted_at DESC LIMIT 20`,
  ]);
  return {pending:decodeRows(pending),grants:decodeRows(grants)};
}

export async function applyDelegationAction(actor:Subject,resource:string,action:DelegationAction):Promise<string>{
  const db=database(actor);
  // Scope the request/approval to the configured resource as well as the owner.
  // Request and grant binding fields are immutable through application APIs.
  const rows=action.action==='revoke'
    ?await db`SELECT public.revoke_mcp_create_permission(g.id,${actor.id}::uuid) AS outcome
       FROM public.mcp_create_grants g WHERE g.id=${action.grantId}::uuid
       AND g.account_id=${actor.id}::uuid AND g.resource=${resource}`
    :await db`SELECT public.decide_mcp_create_permission(r.id,${actor.id}::uuid,${action.action==='approve'},${randomUUID()}::uuid) AS outcome
       FROM public.mcp_create_requests r WHERE r.id=${action.requestId}::uuid
       AND r.account_id=${actor.id}::uuid AND r.resource=${resource}`;
  return typeof rows[0]?.outcome==='string'?rows[0].outcome:'not_found';
}
