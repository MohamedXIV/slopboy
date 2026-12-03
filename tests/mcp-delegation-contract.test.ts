import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {delegationOrigin,parseDelegationAction,validDelegationMutation} from '../apps/web/server/mcp-delegation-contract.ts';
const origin='https://dev.example';
const env={VERCEL_ENV:'preview',MCP_DEV_OAUTH_ENABLED:'1',MCP_DEV_DELEGATION_ENABLED:'1',MCP_DEV_OAUTH_RESOURCE:origin+'/api/mcp/dev'};
test('delegation UI requires both flags and a configured Preview resource',()=>{
  assert.equal(delegationOrigin(env),origin);
  for(const override of [{VERCEL_ENV:'production'},{MCP_DEV_DELEGATION_ENABLED:'0'},{MCP_DEV_OAUTH_ENABLED:'0'},
    {MCP_DEV_OAUTH_RESOURCE:'http://dev.example/api/mcp/dev'},{MCP_DEV_OAUTH_RESOURCE:origin+'/api/mcp'}])
    assert.equal(delegationOrigin({...env,...override}),null);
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
