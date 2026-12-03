import {neon} from '@neondatabase/serverless';
import type {ExecuteDelegatedCreate} from './delegated-mcp-draft-writer.ts';

/** No use of the unrestricted dashboard executor. The database rechecks the active grant. */
export const executeDelegatedCreate:ExecuteDelegatedCreate=async (context,command)=>{
  const url=process.env.DATABASE_URL;
  if(!url)throw Error('Private storage unavailable');
  if(command.actorId!==context.subjectId||command.gameId!==null)return {outcome:'forbidden'};
  const db=neon(url);
  const [row]=await db`SELECT * FROM public.save_delegated_mcp_draft(
    ${context.grantId}::uuid,${context.subjectId}::uuid,${context.issuer},${context.clientId},
    ${context.resource},${new Date(context.expiresAtEpochSeconds*1000).toISOString()}::timestamptz,
    ${command.newGameId}::uuid,${command.revisionId}::uuid,${command.submission}::uuid,
    ${command.fingerprint},${JSON.stringify(command.metadata)}::jsonb,${JSON.stringify(command.manifest)}::jsonb,
    ${command.language},${command.source})`;
  return row;
};
