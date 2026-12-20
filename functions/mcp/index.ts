/**
 * Neon Function entrypoint for the Slopboy Remote MCP server.
 * Lazily validates configuration and initializes one pooled pg connection per isolate.
 */

import { createMcpAuth } from '@neon/oauth/mcp';
import { createMcpFunctionApp } from './app.ts';
import { readMcpFunctionConfig } from './config.ts';
import { createMcpDelegationStore, getDatabasePool } from './store.ts';

let cachedApp: ReturnType<typeof createMcpFunctionApp> | undefined;

function getApp() {
  if (cachedApp) return cachedApp;
  const config = readMcpFunctionConfig(process.env);
  const auth = createMcpAuth({
    baseUrl: config.issuer,
    resource: config.resource,
    scopesSupported: [...config.scopesSupported],
  });
  const delegation = createMcpDelegationStore({
    pool: getDatabasePool(process.env.DATABASE_URL),
    issuer: config.issuer,
    resource: config.resource,
    approvalOrigin: config.approvalOrigin,
  });
  cachedApp = createMcpFunctionApp({ config, auth, delegation });
  return cachedApp;
}

export default {
  async fetch(request: Request): Promise<Response> {
    try {
      return await getApp().fetch(request);
    } catch {
      return new Response(
        JSON.stringify({ error: 'MCP server configuration unavailable' }),
        {
          status: 503,
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        },
      );
    }
  },
};
