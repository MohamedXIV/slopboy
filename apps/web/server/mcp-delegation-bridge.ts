import {neon} from '@neondatabase/serverless';
import {randomUUID} from 'node:crypto';
import {isGameUuid} from '../../../packages/catalog/src/index.ts';
import type {DraftSaveRequest,DraftSaveReceipt} from '../../../packages/mcp/src/index.ts';
import {createDelegatedMcpDraftWriter} from './delegated-mcp-draft-writer.ts';
import {executeDelegatedCreate} from './delegated-mcp-draft-db.ts';
import type {VerifiedDelegationIdentity} from './mcp-delegation-identity.ts';

type Writer=(draft:DraftSaveRequest)=>Promise<DraftSaveReceipt>;
export interface DevDelegation {
  readonly issuer:string;
  readonly resource:string;
  readonly requestPermission:(identity:VerifiedDelegationIdentity)=>Promise<unknown>;
  readonly resolveWriter:(identity:VerifiedDelegationIdentity)=>Promise<Writer|null>;
}
function database(){
  const url=process.env.DATABASE_URL;
  if(!url)throw Error('PRIVATE_STORAGE_UNAVAILABLE');
  return neon(url);
}

/** Only match an existing verified managed-auth user and Slopboy profile.
 * No bootstrap via bearer token. Deployment must verify the DB and Auth
 * are the same isolated dev account authority before enabling this feature. */
async function resolveCreator(id:string){
  if(!isGameUuid(id))return null;
  const sql=database();
  const [row]=await sql`SELECT u.id,a."emailVerified" AS verified
    FROM public.users u JOIN neon_auth."user" a ON a.id=u.id
    WHERE u.id=${id}::uuid AND u.role<>'system' AND a."emailVerified" IS TRUE`;
  return row?.id===id&&row.verified===true?{id,emailVerified:true}:null;
}

export function createDevDelegation(issuer:string,resource:string):DevDelegation{
  const approvalUrl=new URL('/dashboard/connected-apps',resource).href;
  const valid=(ctx:VerifiedDelegationIdentity)=>ctx.issuer===issuer&&ctx.resource===resource;
  async function grant(ctx:VerifiedDelegationIdentity){
    const sql=database();
    const [row]=await sql`SELECT g.id FROM public.mcp_create_grants g
      WHERE g.account_id=${ctx.subjectId}::uuid AND g.issuer=${issuer}
        AND g.client_id=${ctx.clientId} AND g.resource=${resource}
        AND g.revoked_at IS NULL AND g.expires_at>clock_timestamp()
      ORDER BY g.granted_at DESC LIMIT 1`;
    return typeof row?.id==='string'&&isGameUuid(row.id)?row.id:null;
  }
  return {
    issuer,resource,
    async requestPermission(ctx){
      if(!valid(ctx)||!await resolveCreator(ctx.subjectId))
        return {ok:false,error:'VERIFIED_ACCOUNT_REQUIRED',approvalUrl,
          message:'Sign in to the Slopboy development dashboard and verify your account first.'};
      if(await grant(ctx))return {ok:true,status:'approved',approvalUrl};
      const sql=database();
      const [pending]=await sql`SELECT r.id FROM public.mcp_create_requests r
        WHERE r.account_id=${ctx.subjectId}::uuid AND r.issuer=${issuer}
        AND r.client_id=${ctx.clientId} AND r.resource=${resource}
        AND r.decided_at IS NULL AND r.expires_at>clock_timestamp()
        ORDER BY r.requested_at DESC LIMIT 1`;
      if(pending)return {ok:true,status:'pending',approvalUrl,message:'The player must approve the request in Slopboy.'};
      const [row]=await sql`SELECT public.request_mcp_create_permission(
        ${randomUUID()}::uuid,${ctx.subjectId}::uuid,${issuer},${ctx.clientId},${resource},
        ${new Date(ctx.expiresAtEpochSeconds*1000).toISOString()}::timestamptz) AS outcome`;
      return row?.outcome==='pending'?{ok:true,status:'pending',approvalUrl,message:'The player must approve the request in Slopboy.'}:
        {ok:false,error:row?.outcome==='quota'?'PERMISSION_REQUEST_LIMIT':'FORBIDDEN'};
    },
    async resolveWriter(ctx){
      if(!valid(ctx)||!await resolveCreator(ctx.subjectId))return null;
      const grantId=await grant(ctx);
      if(!grantId)return null;
      // The database wrapper rechecks this exact grant at commit, including retries.
      return createDelegatedMcpDraftWriter({...ctx,grantId},resolveCreator,executeDelegatedCreate);
    },
  };
}
