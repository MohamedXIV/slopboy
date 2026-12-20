import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {delegationConfig,delegationOrigin,parseDelegationAction,validDelegationMutation} from '../apps/web/server/mcp-delegation-contract.ts';
const origin='https://dev.example';
const mcpFunctionResource='https://branch-mcp.compute.c-8.eu-central-1.aws.neon.tech/mcp';
const env={VERCEL_ENV:'preview',MCP_DEV_OAUTH_ENABLED:'1',MCP_DEV_DELEGATION_ENABLED:'1',MCP_DEV_OAUTH_RESOURCE:origin+'/api/mcp/dev'};
test('delegation UI requires both flags and a configured Preview resource',()=>{
  assert.deepEqual(delegationConfig(env),{origin,resource:origin+'/api/mcp/dev'});
  assert.equal(delegationOrigin(env),origin);
  for(const override of [{VERCEL_ENV:'production'},{MCP_DEV_DELEGATION_ENABLED:'0'},{MCP_DEV_OAUTH_ENABLED:'0'},
    {MCP_DEV_OAUTH_RESOURCE:'http://dev.example/api/mcp/dev'},{MCP_DEV_OAUTH_RESOURCE:origin+'/api/mcp'}])
    assert.equal(delegationOrigin({...env,...override}),null);
});
test('delegation UI supports Neon Function /mcp resource with explicit dashboard approval origin',()=>{
  const fnEnv={
    VERCEL_ENV:'preview',
    MCP_DEV_OAUTH_ENABLED:'1',
    MCP_DEV_DELEGATION_ENABLED:'1',
    MCP_OAUTH_RESOURCE:mcpFunctionResource,
    MCP_APPROVAL_ORIGIN:origin,
  };
  assert.deepEqual(delegationConfig(fnEnv),{origin,resource:mcpFunctionResource});
  assert.equal(delegationOrigin(fnEnv),origin);
  // Falls back to legacy MCP_DEV_OAUTH_RESOURCE origin if MCP_APPROVAL_ORIGIN is omitted.
  assert.deepEqual(
    delegationConfig({...fnEnv,MCP_APPROVAL_ORIGIN:undefined,MCP_DEV_OAUTH_RESOURCE:origin+'/api/mcp/dev'}),
    {origin,resource:mcpFunctionResource},
  );
  // Fails closed without any valid dashboard origin or with invalid /mcp URL.
  assert.equal(delegationConfig({...fnEnv,MCP_APPROVAL_ORIGIN:undefined}),null);
  assert.equal(delegationConfig({...fnEnv,MCP_OAUTH_RESOURCE:'http://branch-mcp.example/mcp'}),null);
  assert.equal(delegationConfig({...fnEnv,MCP_OAUTH_RESOURCE:'https://branch-mcp.example/api/mcp'}),null);
  assert.equal(delegationConfig({...fnEnv,MCP_OAUTH_RESOURCE:'https://branch-mcp.example/mcp?x=1'}),null);
  assert.equal(delegationConfig({...fnEnv,VERCEL_ENV:'production'}),null);
});
test('only explicit same-origin browser JSON actions pass the CSRF boundary',()=>{
  const request=(headers:Record<string,string>,method='POST')=>new Request(origin+'/api/account/connected-apps',{method,headers});
  const headers={origin,'x-slopboy-intent':'mcp-delegation','sec-fetch-site':'same-origin'};
  assert.equal(validDelegationMutation(request(headers),origin),true);
  assert.equal(validDelegationMutation(request({...headers,origin:'https://foreign.example'}),origin),false);
  assert.equal(validDelegationMutation(request({...headers,'sec-fetch-site':'cross-site'}),origin),false);
  assert.equal(validDelegationMutation(request({origin}),origin),false);
  assert.equal(validDelegationMutation(request(headers,'GET'),origin),false);
});
test('consent input is closed: no account, issuer, client, grant duration or scope from a caller',()=>{
  const id=randomUUID();
  assert.deepEqual(parseDelegationAction({action:'approve',requestId:id}),{action:'approve',requestId:id});
  assert.deepEqual(parseDelegationAction({action:'deny',requestId:id}),{action:'deny',requestId:id});
  assert.deepEqual(parseDelegationAction({action:'revoke',grantId:id}),{action:'revoke',grantId:id});
  for(const bad of [null,[],{action:'approve',requestId:id,accountId:id},{action:'approve',requestId:id,clientId:'fake'},
   {action:'approve',requestId:id,days:365},{action:'approve',grantId:id},{action:'revoke',grantId:'bad'},
   {action:'create',requestId:id},{action:'approve',requestId:id,permission:'games:publish'}])
   assert.equal(parseDelegationAction(bad),null);
});
