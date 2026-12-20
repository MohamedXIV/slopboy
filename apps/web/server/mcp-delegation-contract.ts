import {isGameUuid} from '../../../packages/catalog/src/index.ts';
import {sameOriginMutation} from '../lib/auth/auth-contract.ts';

export type DelegationAction =
  | {readonly action:'approve'|'deny';readonly requestId:string}
  | {readonly action:'revoke';readonly grantId:string};

export interface DelegationConfig {
  readonly origin:string;
  readonly resource:string;
}

function strictHttpsUrl(raw:string|undefined):URL|null {
  if(!raw||!URL.canParse(raw))return null;
  const url=new URL(raw);
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)return null;
  return url;
}

/** This surface is deliberately independent of the read-only connector gate. */
export function delegationConfig(env:NodeJS.ProcessEnv):DelegationConfig|null {
  if(env.VERCEL_ENV!=='preview'||env.MCP_DEV_OAUTH_ENABLED!=='1'||env.MCP_DEV_DELEGATION_ENABLED!=='1')return null;
  const functionResource=env.MCP_OAUTH_RESOURCE?.trim();
  if(functionResource){
    const mcpUrl=strictHttpsUrl(functionResource);
    if(!mcpUrl||mcpUrl.pathname!=='/mcp')return null;
    const approvalUrl=strictHttpsUrl(env.MCP_APPROVAL_ORIGIN?.trim());
    const legacyUrl=strictHttpsUrl(env.MCP_DEV_OAUTH_RESOURCE?.trim());
    const origin=approvalUrl?.origin??legacyUrl?.origin??null;
    if(!origin)return null;
    return {origin,resource:mcpUrl.href};
  }
  const url=strictHttpsUrl(env.MCP_DEV_OAUTH_RESOURCE?.trim());
  if(!url||url.pathname!=='/api/mcp/dev')return null;
  return {origin:url.origin,resource:url.href};
}

export function delegationOrigin(env:NodeJS.ProcessEnv):string|null {
  return delegationConfig(env)?.origin??null;
}

export function validDelegationMutation(request:Request,origin:string):boolean {
  return request.method==='POST'&&request.headers.get('origin')===origin&&
    request.headers.get('x-slopboy-intent')==='mcp-delegation'&&
    sameOriginMutation(request.headers.get('origin'),request.url,
      request.headers.get('sec-fetch-site'),request.headers.get('host'));
}

export function parseDelegationAction(raw:unknown):DelegationAction|null {
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
  const body=raw as Record<string,unknown>;
  if(Object.keys(body).length!==2)return null;
  if((body.action==='approve'||body.action==='deny')&&typeof body.requestId==='string'&&isGameUuid(body.requestId))
    return {action:body.action,requestId:body.requestId};
  if(body.action==='revoke'&&typeof body.grantId==='string'&&isGameUuid(body.grantId))
    return {action:body.action,grantId:body.grantId};
  return null;
}

export interface DelegationEntry {
  readonly id:string;
  readonly clientId:string;
  readonly resource:string;
  readonly issuer:string;
  readonly expiresAt:string;
}
export interface DelegationDashboard {
  readonly pending:readonly DelegationEntry[];
  readonly grants:readonly DelegationEntry[];
}
