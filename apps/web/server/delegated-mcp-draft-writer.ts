import {isGameUuid} from '../../../packages/catalog/src/index.ts';
import type {DraftSaveRequest,DraftSaveReceipt} from '../../../packages/mcp/src/index.ts';
import {createMcpDraftWriter,type ResolveVerifiedCreator} from './mcp-draft-writer.ts';
import type {SourceSaveCommand} from './private-source-save.ts';

/** Server-only context from a verified resource-bound access token and a trusted grant lookup.
 * Never deserialize this type from MCP tool arguments or browser-supplied claims. */
export interface DelegatedCreateContext {
  readonly grantId:string;
  readonly subjectId:string;
  readonly issuer:string;
  readonly clientId:string;
  readonly resource:string;
  readonly expiresAtEpochSeconds:number;
}
export type ExecuteDelegatedCreate = (context:DelegatedCreateContext,command:SourceSaveCommand)=>Promise<unknown>;
function https(value:string):boolean {
  if(typeof value!=='string'||Buffer.byteLength(value)>2048||!URL.canParse(value))return false;
  const url=new URL(value);
  return url.protocol==='https:'&&!url.username&&!url.password&&!url.search&&!url.hash;
}
export function createDelegatedMcpDraftWriter(context:DelegatedCreateContext,
  resolveCreator:ResolveVerifiedCreator,execute:ExecuteDelegatedCreate,
  now:()=>number=Date.now) {
  // Capture immutable values; do not let a mutable caller alter authorization between awaits.
  const verified=Object.freeze({...context});
  return async (draft:DraftSaveRequest):Promise<DraftSaveReceipt>=>{
    if(!isGameUuid(verified.grantId)||!isGameUuid(verified.subjectId)||
      draft.ownerId!==verified.subjectId||!https(verified.issuer)||!https(verified.resource)||
      typeof verified.clientId!=='string'||!verified.clientId.trim()||Buffer.byteLength(verified.clientId)>2048||
      !Number.isSafeInteger(verified.expiresAtEpochSeconds)||verified.expiresAtEpochSeconds<=now()/1000||
      !Number.isFinite(new Date(verified.expiresAtEpochSeconds*1000).getTime()))
      return {ok:false,error:'FORBIDDEN'};
    return createMcpDraftWriter(resolveCreator,command=>{
      if(command.actorId!==verified.subjectId||command.gameId!==null)
        return Promise.resolve({outcome:'forbidden'});
      return execute(verified,command);
    })(draft);
  };
}
