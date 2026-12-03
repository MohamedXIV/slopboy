import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID,createHash} from 'node:crypto';
import {V2_DEVICE_1000} from '../packages/hardware/src/v2.ts';
import {PRIVATE_SOURCE_TEMPLATE} from '../packages/cartridge/src/private-source.ts';
import {createDelegatedMcpDraftWriter,type DelegatedCreateContext} from '../apps/web/server/delegated-mcp-draft-writer.ts';
import type {DraftSaveRequest} from '../packages/mcp/src/index.ts';

const now=()=>1_800_000_000_000;
const ctx:DelegatedCreateContext={grantId:randomUUID(),subjectId:randomUUID(),issuer:'https://issuer.example/auth',
  clientId:'https://client.example/metadata.json',resource:'https://dev.example/api/mcp/dev',expiresAtEpochSeconds:now()/1000+60};
const draft:DraftSaveRequest={ownerId:ctx.subjectId,title:'Moon Game',engineId:PRIVATE_SOURCE_TEMPLATE.id,
 engineVersion:PRIVATE_SOURCE_TEMPLATE.version,deviceProfile:V2_DEVICE_1000.id,deviceRevision:V2_DEVICE_1000.revision,
 submissionId:randomUUID(),language:'typescript',sourceCode:'export default function setup() {}'};

test('delegated creation passes exact verified identity to the transaction and returns its durable receipt',async()=>{
 const writer=createDelegatedMcpDraftWriter(ctx,async id=>({id,emailVerified:true}),async (context,command)=>{
  assert.deepEqual(context,ctx);assert.equal(command.actorId,ctx.subjectId);assert.equal(command.gameId,null);
  return {outcome:'stored',game_id:command.newGameId,revision_id:command.revisionId,checksum:createHash('sha256').update(command.source).digest('hex')};
 },now);
 assert.equal((await writer(draft)).ok,true);
});
test('no grant, expired token, invalid issuer, missing client or different owner never reaches storage',async()=>{
 let calls=0;
 for(const change of [{grantId:''},{expiresAtEpochSeconds:now()/1000},{issuer:'http://issuer.example'},{clientId:''},{subjectId:randomUUID()}]){
  const writer=createDelegatedMcpDraftWriter({...ctx,...change},async id=>({id,emailVerified:true}),async()=>{calls++;return null;},now);
  assert.deepEqual(await writer(draft),{ok:false,error:'FORBIDDEN'});
 }
 assert.equal(calls,0);
});
test('transaction denial is authoritative even when identity and token are valid',async()=>{
 const writer=createDelegatedMcpDraftWriter(ctx,async id=>({id,emailVerified:true}),async()=>({outcome:'forbidden'}),now);
 assert.deepEqual(await writer(draft),{ok:false,error:'FORBIDDEN'});
});
