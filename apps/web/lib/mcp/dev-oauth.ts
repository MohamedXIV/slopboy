import { createMcpAuth, type McpAuth } from '@neon/oauth/mcp';
import { createMetadataHandlers, withMcpAuth } from '@neon/oauth/mcp/next';
import { handleMcpHttpRequest, MCP_TOOLS, processVerifiedDraftCall } from '@slopboy/mcp';
import { delegationConfig } from '../../server/mcp-delegation-contract.ts';
import { createDevDelegation, type DevDelegation } from '../../server/mcp-delegation-bridge.ts';
import { verifiedDelegationIdentity } from '../../server/mcp-delegation-identity.ts';
import { readBoundedBytes } from '../../server/bounded-json.ts';

const scope = 'openid';
// Gemini currently supports through 2025-11-25. Keep older Streamable HTTP
// handshake revisions for other connectors; this is a stateless JSON-only preview.
const supportedVersions = ['2025-11-25', '2025-06-18', '2025-03-26'] as const;
const preferredVersion = supportedVersions[0];
const isSupportedVersion = (version: unknown): version is typeof supportedVersions[number] =>
  typeof version === 'string' && supportedVersions.some(item => item === version);
const maxRequestBytes = 400_000;
const readOnlyAnnotations = {readOnlyHint: true, destructiveHint: false, openWorldHint: false};
const accountTool = {
  name: 'get_connected_account',
  description: 'Returns the authorized Slopboy test account ID. Read only.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: readOnlyAnnotations,
};

function httpsUrl(value: string | undefined): URL | undefined {
  if (!value || !URL.canParse(value)) return;
  const url = new URL(value);
  if (url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash) return url;
}

export function readDevOAuthConfig(env: NodeJS.ProcessEnv) {
  if (env.VERCEL_ENV !== 'preview' || env.MCP_DEV_OAUTH_ENABLED !== '1') return;
  const issuer = httpsUrl(env.MCP_DEV_OAUTH_ISSUER);
  const resource = httpsUrl(env.MCP_DEV_OAUTH_RESOURCE);
  if (!issuer || !resource || resource.pathname !== '/api/mcp/dev') return;

  return {
    baseUrl: issuer.href.replace(/\/$/, ''),
    resource: resource.href,
    scopesSupported: [scope, 'offline_access'],
  };
}

const permissionTool={
  name:'request_game_creation_permission',
  description:'Request human approval to create private game drafts. This does not grant access. Ask the user to open the returned Slopboy dashboard and approve before trying creation.',
  inputSchema:{type:'object',properties:{},additionalProperties:false},
  annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false},
};
const delegatedCreateTool={
  name:'create_game_draft',
  description:'Save validated private KAPLAY source for the connected account, after explicit creation permission. If permission is missing, request it and wait for the human. Reuse submissionId for retries. Not a build or playable preview.',
  inputSchema:MCP_TOOLS.find(tool=>tool.name==='create_game_draft')!.inputSchema,
  annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false},
};

export function createDevMcpHandlers(auth: McpAuth, delegation?: DevDelegation) {
  const metadata = createMetadataHandlers(auth);
  const protectedRequest = withMcpAuth(auth, async (request, identity) => {
    if (identity.expiresAt === undefined || !Number.isFinite(identity.expiresAt)) {
      return Response.json({ error: 'invalid_token' }, {
        status: 401,
        headers: { 'WWW-Authenticate': `Bearer error="invalid_token", resource_metadata="${auth.resourceMetadataUrl}"` },
      });
    }

    if (request.method === 'GET') {
      return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    }
    const versionHeader = request.headers.get('mcp-protocol-version');
    if (versionHeader !== null && !isSupportedVersion(versionHeader)) {
      return Response.json({jsonrpc: '2.0', id: null,
        error: {code: -32600, message: 'Unsupported MCP protocol version'}}, {status: 400});
    }
    let body: string;
    try {
      body = new TextDecoder('utf-8', {fatal: true}).decode(await readBoundedBytes(request, maxRequestBytes));
    } catch {
      return Response.json({jsonrpc: '2.0', id: null,
        error: {code: -32600, message: 'Invalid or oversized request body'}}, {status: 400});
    }
    let message: {
      jsonrpc?: unknown;
      id?: string | number | null;
      method?: string;
      params?: { name?: string; arguments?: unknown; protocolVersion?: unknown };
    } | null;
    try {
      message = JSON.parse(body);
    } catch {
      message = null;
    }

    if (message?.jsonrpc === '2.0' && message.id === undefined &&
        (message.method === 'notifications/initialized' || message.method === 'notifications/cancelled')) {
      return new Response(null, { status: 202 });
    }

    if (message?.jsonrpc === '2.0' && message.method === 'tools/call' && message.params?.name === accountTool.name) {
      const args = message.params.arguments;
      const id = message.id;
      if (typeof id !== 'string' && typeof id !== 'number') {
        return Response.json({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32600, message: 'A request ID is required' },
        }, { status: 400 });
      }
      if (args !== undefined && (typeof args !== 'object' || args === null || Array.isArray(args) || Object.keys(args).length > 0)) {
        return Response.json({
          jsonrpc: '2.0',
          id: message.id,
          error: { code: -32602, message: 'This tool takes no arguments' },
        });
      }
      return Response.json({
        jsonrpc: '2.0',
        id: message.id,
        result: { content: [{ type: 'text', text: JSON.stringify({ accountId: identity.sub }) }] },
      });
    }

    if (delegation && message?.jsonrpc==='2.0' && message.method==='tools/call' &&
        (message.params?.name===permissionTool.name||message.params?.name===delegatedCreateTool.name)) {
      const id=message.id;
      if(typeof id!=='string'&&typeof id!=='number')
        return Response.json({jsonrpc:'2.0',id:null,error:{code:-32600,message:'A request ID is required'}},{status:400});
      const args=message.params.arguments;
      if(message.params.name===permissionTool.name&&args!==undefined&&
         (typeof args!=='object'||args===null||Array.isArray(args)||Object.keys(args).length!==0))
        return Response.json({jsonrpc:'2.0',id,error:{code:-32602,message:'This tool takes no arguments'}});
      const ctx=verifiedDelegationIdentity(identity,delegation.issuer,delegation.resource);
      const reply=(data:unknown)=>Response.json({jsonrpc:'2.0',id,result:{content:[{type:'text',text:JSON.stringify(data)}]}});
      if(!ctx)return reply({ok:false,error:'FORBIDDEN'});
      try {
        if(message.params.name===permissionTool.name)return reply(await delegation.requestPermission(ctx));
        const writer=await delegation.resolveWriter(ctx);
        if(!writer)return reply({ok:false,error:'CREATION_PERMISSION_REQUIRED',
          approvalUrl:new URL('/dashboard/connected-apps',delegation.resource).href,
          message:'Call request_game_creation_permission, then wait for explicit human approval.'});
        return Response.json(await processVerifiedDraftCall(id,args,ctx.subjectId,writer));
      }catch {return reply({ok:false,error:'PRIVATE_STORAGE_UNAVAILABLE'});}
    }

    const response = await handleMcpHttpRequest({ method: 'POST', headers: {}, body }, {});
    if (response.status === 200 && (message?.method === 'initialize' || message?.method === 'tools/list')) {
      const data = JSON.parse(response.body);
      if (data.result && message.method === 'initialize') {
        const requested = message.params?.protocolVersion;
        data.result.protocolVersion = isSupportedVersion(requested) ? requested : preferredVersion;
      }
      if (data.result && message.method === 'tools/list') {
        // Only the unauthenticated catalog dispatcher is used here; no write adapter.
        data.result.tools = data.result.tools.map((tool: Record<string, unknown>) =>
          ({...tool, annotations: readOnlyAnnotations}));
        data.result.tools.push(accountTool);
        if(delegation)data.result.tools.push(permissionTool,delegatedCreateTool);
      }
      return Response.json(data);
    }

    return new Response(response.body, { status: response.status, headers: response.headers });
  }, { requiredScopes: [scope] });

  return {
    metadata,
    async handleRequest(request: Request) {
      // Remote connector backends normally omit Origin. Reject a supplied foreign
      // origin rather than trusting a browser-controlled destination or enabling CORS.
      const origin = request.headers.get('origin');
      if (origin !== null && origin !== new URL(auth.resourceMetadataUrl).origin) {
        return Response.json({error: 'invalid_origin'}, {status: 403, headers: {'Cache-Control': 'no-store'}});
      }
      const response = await protectedRequest(request, undefined);
      response.headers.set('Cache-Control', 'no-store');
      return response;
    },
  };
}

let handlers: ReturnType<typeof createDevMcpHandlers> | undefined;

export function devMcpHandlers() {
  const config = readDevOAuthConfig(process.env);
  if (!config) return;
  // The public read-only connector remains unchanged unless explicitly enabled.
  // The verified SDK instance and grant adapter use the same issuer/resource.
  const delegation = delegationConfig(process.env)?.resource === config.resource
    ? createDevDelegation(config.baseUrl, config.resource)
    : undefined;
  return handlers ??= createDevMcpHandlers(createMcpAuth(config),delegation);
}

/** Root discovery fallback for clients that do not follow the path-specific challenge.
 * Only the explicitly enabled Preview on its configured resource origin may advertise it.
 */
export function isDevResourceOrigin(requestUrl: string, env: NodeJS.ProcessEnv): boolean {
  const config = readDevOAuthConfig(env);
  return Boolean(config && URL.canParse(requestUrl) &&
    new URL(requestUrl).origin === new URL(config.resource).origin);
}

export function devRootMetadata(request: Request): Response | undefined {
  if (!isDevResourceOrigin(request.url, process.env)) return;
  return devMcpHandlers()?.metadata.GET(request);
}
