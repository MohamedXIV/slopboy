/**
 * Hono HTTP application for the Slopboy Remote MCP Neon Function.
 * Serves RFC 9728 Protected Resource Metadata publicly and guards `/mcp` with
 * OAuth 2.1 Bearer token verification, strict origin/method/size checks, and
 * stateless Streamable HTTP transport.
 */

import { Hono, type MiddlewareHandler } from 'hono';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import type { McpAuth } from '@neon/oauth/mcp';
import { honoMcp, type McpAuthVariables } from '@neon/oauth/mcp/hono';
import { readBoundedBytes } from '../../apps/web/server/bounded-json.ts';
import {
  MCP_MAX_REQUEST_BYTES,
  MCP_REQUIRED_SCOPE,
  isAllowedRequestOrigin,
  isSupportedProtocolVersion,
  type McpFunctionConfig,
} from './config.ts';
import { createSlopboyMcpServer } from './server.ts';
import type { McpDelegationStore } from './store.ts';

export interface McpFunctionAppDependencies {
  readonly config: McpFunctionConfig;
  readonly authMiddleware?: MiddlewareHandler<McpAuthVariables>;
  readonly auth?: McpAuth;
  readonly delegation: McpDelegationStore;
  readonly now?: () => number;
}

const SECURITY_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
} as const;

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set('Cache-Control', SECURITY_HEADERS['Cache-Control']);
  headers.set('X-Content-Type-Options', SECURITY_HEADERS['X-Content-Type-Options']);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function jsonError(
  status: number,
  body: Record<string, unknown>,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...SECURITY_HEADERS,
      ...extraHeaders,
    },
  });
}

export function createMcpFunctionApp(deps: McpFunctionAppDependencies): Hono<McpAuthVariables> {
  const { config, delegation, now } = deps;
  const resourceOrigin = new URL(config.resource).origin;
  const app = new Hono<McpAuthVariables>();

  // Always apply no-store and nosniff headers across metadata and MCP responses.
  app.use('*', async (c, next) => {
    await next();
    c.header('Cache-Control', SECURITY_HEADERS['Cache-Control']);
    c.header('X-Content-Type-Options', SECURITY_HEADERS['X-Content-Type-Options']);
  });

  // Reject foreign browser Origin headers on /mcp before auth or transport runs.
  app.use('/mcp', async (c, next) => {
    const origin = c.req.header('origin') ?? null;
    if (!isAllowedRequestOrigin(origin, resourceOrigin)) {
      return jsonError(403, { error: 'invalid_origin' });
    }
    await next();
  });

  // Mount RFC 9728 metadata routes (public) and Bearer auth middleware for /mcp.
  const guard =
    deps.authMiddleware ??
    (deps.auth
      ? honoMcp(deps.auth, {
          path: '/mcp',
          requiredScopes: [MCP_REQUIRED_SCOPE],
        })
      : null);
  if (!guard) {
    throw new Error('MCP_AUTH_MIDDLEWARE_REQUIRED');
  }
  app.use(guard);

  // Stateless Streamable HTTP server: reject GET and DELETE cleanly to prevent idle SSE hangs.
  app.on(['GET', 'DELETE'], '/mcp', () =>
    jsonError(
      405,
      {
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Method not allowed.' },
        id: null,
      },
      { Allow: 'POST' },
    ),
  );

  app.post('/mcp', async (c) => {
    const identity = c.get('auth');
    const authInfo = c.get('authInfo');

    if (
      !identity ||
      identity.expiresAt === undefined ||
      !Number.isFinite(identity.expiresAt)
    ) {
      const metadataUrl = deps.auth?.resourceMetadataUrl;
      const challenge = metadataUrl
        ? `Bearer error="invalid_token", resource_metadata="${metadataUrl}"`
        : 'Bearer error="invalid_token"';
      return jsonError(401, { error: 'invalid_token' }, { 'WWW-Authenticate': challenge });
    }

    const versionHeader = c.req.header('mcp-protocol-version');
    if (versionHeader !== undefined && !isSupportedProtocolVersion(versionHeader)) {
      return jsonError(400, {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Unsupported MCP protocol version' },
      });
    }

    let rawText: string;
    try {
      const rawBytes = await readBoundedBytes(c.req.raw, MCP_MAX_REQUEST_BYTES);
      rawText = new TextDecoder('utf-8', { fatal: true }).decode(rawBytes);
    } catch {
      return jsonError(400, {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Invalid or oversized request body' },
      });
    }

    let parsedBody: unknown;
    try {
      parsedBody = JSON.parse(rawText);
    } catch {
      return jsonError(400, {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error: invalid JSON' },
      });
    }

    // Acknowledge MCP client notifications quickly without spinning up a transport session.
    if (
      parsedBody &&
      typeof parsedBody === 'object' &&
      !Array.isArray(parsedBody) &&
      (parsedBody as Record<string, unknown>).jsonrpc === '2.0' &&
      (parsedBody as Record<string, unknown>).id === undefined &&
      ((parsedBody as Record<string, unknown>).method === 'notifications/initialized' ||
        (parsedBody as Record<string, unknown>).method === 'notifications/cancelled')
    ) {
      return new Response(null, { status: 202, headers: SECURITY_HEADERS });
    }

    try {
      const server = createSlopboyMcpServer({
        caller: {
          sub: identity.sub,
          clientId: identity.clientId,
          expiresAt: identity.expiresAt,
        },
        delegation,
        now,
      });

      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
      });

      await server.connect(transport);
      const response = await transport.handleRequest(c.req.raw, {
        authInfo,
        parsedBody,
      });
      return withSecurityHeaders(response);
    } catch {
      return jsonError(500, {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32603, message: 'Internal error' },
      });
    }
  });

  return app;
}
