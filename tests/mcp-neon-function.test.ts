import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { MiddlewareHandler } from 'hono';
import { createMcpAuth } from '@neon/oauth/mcp';
import type { McpAuthVariables } from '@neon/oauth/mcp/hono';
import { PRIVATE_SOURCE_TEMPLATE } from '../packages/cartridge/src/private-source.ts';
import { V2_DEVICE_1000 } from '../packages/hardware/src/v2.ts';
import { readMcpFunctionConfig } from '../functions/mcp/config.ts';
import { createMcpFunctionApp } from '../functions/mcp/app.ts';
import { createMcpDelegationStore, type PgPoolLike } from '../functions/mcp/store.ts';
import mcpEntrypoint from '../functions/mcp/index.ts';

const ISSUER = 'https://auth.example.com';
const RESOURCE = 'https://br-test-mcp.compute.example.neon.tech/mcp';
const APPROVAL_ORIGIN = 'https://slopboy.example.com';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const GRANT_ID = '22222222-2222-4222-8222-222222222222';
const REQUEST_ID = '33333333-3333-4333-8333-333333333333';
const SUBMISSION_ID = '44444444-4444-4444-8444-444444444444';
const CLIENT_ID = 'https://claude.example.com/client.json';
const NOW_MS = Date.UTC(2026, 11, 18, 12, 0, 0);
const EXPIRES_AT = Math.floor(NOW_MS / 1000) + 3600;

const VALID_KAPLAY_SOURCE = `export default function setup() {
  let score = 0;
  return {
    update() {
      score += 1;
    },
  };
}
`;

function createConfig() {
  return readMcpFunctionConfig({
    MCP_OAUTH_ISSUER: ISSUER,
    MCP_OAUTH_RESOURCE: RESOURCE,
    MCP_APPROVAL_ORIGIN: APPROVAL_ORIGIN,
  });
}

function createStubAuthMiddleware(opts: {
  sub?: string;
  clientId?: string;
  expiresAt?: number;
}): MiddlewareHandler<McpAuthVariables> {
  return async (c, next) => {
    c.set('auth', {
      token: 'stub-token',
      sub: opts.sub ?? USER_ID,
      clientId: opts.clientId ?? CLIENT_ID,
      scopes: ['openid'],
      audience: [RESOURCE],
      claims: { sub: opts.sub ?? USER_ID },
      expiresAt: opts.expiresAt ?? EXPIRES_AT,
    });
    c.set('authInfo', {
      token: 'stub-token',
      clientId: opts.clientId ?? CLIENT_ID,
      scopes: ['openid'],
      expiresAt: opts.expiresAt ?? EXPIRES_AT,
      extra: { sub: opts.sub ?? USER_ID },
    });
    await next();
  };
}

interface FakeDbState {
  verifiedCreator: boolean;
  activeGrantId: string | null;
  pendingRequestId: string | null;
  requestRpcOutcome: 'pending' | 'quota' | 'forbidden';
  savedDrafts: Map<string, { gameId: string; revisionId: string; checksum: string; fingerprint: string }>;
  queries: { sql: string; values: readonly unknown[] }[];
}

function createFakePool(overrides: Partial<FakeDbState> = {}): { pool: PgPoolLike; state: FakeDbState } {
  const state: FakeDbState = {
    verifiedCreator: true,
    activeGrantId: null,
    pendingRequestId: null,
    requestRpcOutcome: 'pending',
    savedDrafts: new Map(),
    queries: [],
    ...overrides,
  };

  const pool: PgPoolLike = {
    async query(sql, values = []) {
      state.queries.push({ sql, values });

      if (sql.includes('FROM public.users u')) {
        const subjectId = values[0];
        if (!state.verifiedCreator || subjectId !== USER_ID) {
          return { rows: [] };
        }
        return { rows: [{ id: USER_ID, verified: true }] };
      }

      if (sql.includes('FROM public.mcp_create_grants g')) {
        if (!state.activeGrantId) return { rows: [] };
        return { rows: [{ id: state.activeGrantId }] };
      }

      if (sql.includes('FROM public.mcp_create_requests r')) {
        if (!state.pendingRequestId) return { rows: [] };
        return { rows: [{ id: state.pendingRequestId }] };
      }

      if (sql.includes('public.request_mcp_create_permission')) {
        if (state.requestRpcOutcome === 'pending') {
          state.pendingRequestId = String(values[0]);
        }
        return { rows: [{ outcome: state.requestRpcOutcome }] };
      }

      if (sql.includes('public.save_delegated_mcp_draft')) {
        const grantId = values[0];
        const actorId = values[1];
        const newGameId = String(values[6]);
        const revisionId = String(values[7]);
        const submission = String(values[8]);
        const fingerprint = String(values[9]);
        const source = String(values[13]);

        if (!state.activeGrantId || grantId !== state.activeGrantId || actorId !== USER_ID) {
          return { rows: [{ outcome: 'forbidden' }] };
        }

        const existing = state.savedDrafts.get(submission);
        if (existing) {
          if (existing.fingerprint !== fingerprint) {
            return { rows: [{ outcome: 'conflict' }] };
          }
          return {
            rows: [
              {
                outcome: 'replayed',
                game_id: existing.gameId,
                revision_id: existing.revisionId,
                checksum: existing.checksum,
              },
            ],
          };
        }

        const checksum = createHash('sha256').update(source, 'utf8').digest('hex');
        state.savedDrafts.set(submission, {
          gameId: newGameId,
          revisionId,
          checksum,
          fingerprint,
        });
        return {
          rows: [
            {
              outcome: 'stored',
              game_id: newGameId,
              revision_id: revisionId,
              checksum,
            },
          ],
        };
      }

      throw new Error(`Unexpected SQL query in test: ${sql}`);
    },
  };

  return { pool, state };
}

function mcpPostRequest(
  body: unknown,
  extraHeaders: Record<string, string> = {},
): Request {
  return new Request(RESOURCE, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...extraHeaders,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function readMcpJson(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text();
  if (response.headers.get('content-type')?.includes('text/event-stream')) {
    const dataLine = text
      .split('\n')
      .find((line) => line.startsWith('data: '));
    assert.ok(dataLine, `Expected SSE data line in response: ${text}`);
    return JSON.parse(dataLine.slice(6)) as Record<string, unknown>;
  }
  return JSON.parse(text) as Record<string, unknown>;
}

function parseToolPayload(rpc: Record<string, unknown>): Record<string, unknown> {
  const result = rpc.result as { content?: Array<{ type: string; text: string }> };
  assert.ok(result?.content?.[0]?.text, `Expected tool text content: ${JSON.stringify(rpc)}`);
  return JSON.parse(result.content[0].text) as Record<string, unknown>;
}

test('config validation enforces HTTPS URLs, /mcp path, and falls back to NEON_AUTH_BASE_URL', () => {
  const cfg = readMcpFunctionConfig({
    NEON_AUTH_BASE_URL: `${ISSUER}/`,
    MCP_OAUTH_RESOURCE: RESOURCE,
  });
  assert.equal(cfg.issuer, ISSUER);
  assert.equal(cfg.resource, RESOURCE);
  assert.equal(cfg.approvalOrigin, new URL(RESOURCE).origin);

  assert.throws(
    () => readMcpFunctionConfig({ MCP_OAUTH_ISSUER: 'http://insecure.example.com', MCP_OAUTH_RESOURCE: RESOURCE }),
    /MCP_CONFIG_INVALID_ISSUER/,
  );
  assert.throws(
    () => readMcpFunctionConfig({ MCP_OAUTH_ISSUER: ISSUER, MCP_OAUTH_RESOURCE: 'https://example.com/wrong' }),
    /MCP_CONFIG_INVALID_RESOURCE/,
  );
  assert.throws(
    () =>
      readMcpFunctionConfig({
        MCP_OAUTH_ISSUER: ISSUER,
        MCP_OAUTH_RESOURCE: RESOURCE,
        MCP_APPROVAL_ORIGIN: 'https://user:pass@example.com',
      }),
    /MCP_CONFIG_INVALID_APPROVAL_ORIGIN/,
  );
});

test('entrypoint fails closed with 503 when env config is missing', async () => {
  const prevResource = process.env.MCP_OAUTH_RESOURCE;
  delete process.env.MCP_OAUTH_RESOURCE;
  try {
    const res = await mcpEntrypoint.fetch(mcpPostRequest({ jsonrpc: '2.0', id: 1, method: 'ping' }));
    assert.equal(res.status, 503);
    assert.equal(res.headers.get('cache-control'), 'no-store');
  } finally {
    if (prevResource !== undefined) process.env.MCP_OAUTH_RESOURCE = prevResource;
  }
});

test('public RFC 9728 metadata is served and unauthenticated /mcp returns 401 challenge', async () => {
  const config = createConfig();
  const { pool } = createFakePool();
  const delegation = createMcpDelegationStore({
    pool,
    issuer: config.issuer,
    resource: config.resource,
    approvalOrigin: config.approvalOrigin,
    now: () => NOW_MS,
  });
  const auth = createMcpAuth({
    baseUrl: config.issuer,
    resource: config.resource,
    scopesSupported: [...config.scopesSupported],
  });
  const app = createMcpFunctionApp({ config, auth, delegation, now: () => NOW_MS });

  const metaRes = await app.fetch(
    new Request(`${new URL(RESOURCE).origin}/.well-known/oauth-protected-resource`),
  );
  assert.equal(metaRes.status, 200);
  assert.equal(metaRes.headers.get('cache-control'), 'no-store');
  const metaJson = (await metaRes.json()) as {
    resource: string;
    authorization_servers: string[];
    scopes_supported: string[];
  };
  assert.equal(metaJson.resource, RESOURCE);
  assert.deepEqual(metaJson.authorization_servers, [ISSUER]);
  assert.deepEqual(metaJson.scopes_supported, ['openid', 'offline_access']);

  const unauthRes = await app.fetch(mcpPostRequest({ jsonrpc: '2.0', id: 1, method: 'tools/list' }));
  assert.equal(unauthRes.status, 401);
  const wwwAuth = unauthRes.headers.get('www-authenticate') ?? '';
  assert.match(wwwAuth, /Bearer/i);
  assert.match(wwwAuth, /resource_metadata=/);
});

test('rejects foreign Origin (403), unsupported methods (405), bad protocol version (400), and oversized bodies (400)', async () => {
  const config = createConfig();
  const { pool } = createFakePool();
  const delegation = createMcpDelegationStore({
    pool,
    issuer: config.issuer,
    resource: config.resource,
    approvalOrigin: config.approvalOrigin,
    now: () => NOW_MS,
  });
  const app = createMcpFunctionApp({
    config,
    authMiddleware: createStubAuthMiddleware({}),
    delegation,
    now: () => NOW_MS,
  });

  const foreignOriginRes = await app.fetch(
    mcpPostRequest({ jsonrpc: '2.0', id: 1, method: 'ping' }, { Origin: 'https://evil.example' }),
  );
  assert.equal(foreignOriginRes.status, 403);

  const getRes = await app.fetch(new Request(RESOURCE, { method: 'GET' }));
  assert.equal(getRes.status, 405);
  assert.equal(getRes.headers.get('allow'), 'POST');

  const delRes = await app.fetch(new Request(RESOURCE, { method: 'DELETE' }));
  assert.equal(delRes.status, 405);
  assert.equal(delRes.headers.get('allow'), 'POST');

  const badVerRes = await app.fetch(
    mcpPostRequest({ jsonrpc: '2.0', id: 1, method: 'ping' }, { 'mcp-protocol-version': '1999-01-01' }),
  );
  assert.equal(badVerRes.status, 400);

  const hugeBody = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping', pad: 'x'.repeat(410_000) });
  const bigRes = await app.fetch(mcpPostRequest(hugeBody));
  assert.equal(bigRes.status, 400);

  const notifRes = await app.fetch(mcpPostRequest({ jsonrpc: '2.0', method: 'notifications/initialized' }));
  assert.equal(notifRes.status, 202);
});

test('lists all Slopboy discovery, identity, and delegated creation tools with contract version', async () => {
  const config = createConfig();
  const { pool } = createFakePool();
  const delegation = createMcpDelegationStore({
    pool,
    issuer: config.issuer,
    resource: config.resource,
    approvalOrigin: config.approvalOrigin,
    now: () => NOW_MS,
  });
  const app = createMcpFunctionApp({
    config,
    authMiddleware: createStubAuthMiddleware({}),
    delegation,
    now: () => NOW_MS,
  });

  const listRes = await app.fetch(mcpPostRequest({ jsonrpc: '2.0', id: 1, method: 'tools/list' }));
  assert.equal(listRes.status, 200);
  const rpc = await readMcpJson(listRes);
  const tools = (rpc.result as { tools: Array<{ name: string; _meta?: Record<string, unknown> }> }).tools;
  const names = tools.map((t) => t.name).sort();
  assert.deepEqual(names, [
    'create_game_draft',
    'get_connected_account',
    'get_device_specs',
    'get_engine_capabilities',
    'get_game_template',
    'list_supported_devices',
    'list_supported_engines',
    'recommend_engine',
    'request_game_creation_permission',
    'validate_game_source',
  ]);
  for (const tool of tools) {
    assert.equal(tool._meta?.['slopboy.dev/contractVersion'], '1.2.0');
  }

  const acctRes = await app.fetch(
    mcpPostRequest({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'get_connected_account', arguments: {} },
    }),
  );
  const acct = parseToolPayload(await readMcpJson(acctRes));
  assert.deepEqual(acct, { accountId: USER_ID });

  const devRes = await app.fetch(
    mcpPostRequest({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'get_device_specs', arguments: { deviceProfile: V2_DEVICE_1000.id } },
    }),
  );
  const dev = parseToolPayload(await readMcpJson(devRes));
  assert.equal(dev.id, V2_DEVICE_1000.id);
  assert.equal(dev.revision, V2_DEVICE_1000.revision);
});

test('enforces full delegation flow: unapproved denied, request deduplicated, approved draft saved & idempotent', async () => {
  const config = createConfig();
  const { pool, state } = createFakePool({ activeGrantId: null, pendingRequestId: null });
  const delegation = createMcpDelegationStore({
    pool,
    issuer: config.issuer,
    resource: config.resource,
    approvalOrigin: config.approvalOrigin,
    newUuid: () => REQUEST_ID,
    now: () => NOW_MS,
  });
  const app = createMcpFunctionApp({
    config,
    authMiddleware: createStubAuthMiddleware({}),
    delegation,
    now: () => NOW_MS,
  });

  const draftArgs = {
    engineId: PRIVATE_SOURCE_TEMPLATE.id,
    title: 'Orbit Gem',
    sourceCode: VALID_KAPLAY_SOURCE,
    deviceProfile: V2_DEVICE_1000.id,
    deviceRevision: V2_DEVICE_1000.revision,
    submissionId: SUBMISSION_ID,
    language: 'typescript',
  };

  // 1. Before approval -> CREATION_PERMISSION_REQUIRED
  const deniedRes = await app.fetch(
    mcpPostRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'create_game_draft', arguments: draftArgs },
    }),
  );
  const denied = parseToolPayload(await readMcpJson(deniedRes));
  assert.equal(denied.ok, false);
  assert.equal(denied.error, 'CREATION_PERMISSION_REQUIRED');
  assert.equal(denied.approvalUrl, `${APPROVAL_ORIGIN}/dashboard/connected-apps`);

  // 2. First permission request inserts pending row
  const req1Res = await app.fetch(
    mcpPostRequest({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'request_game_creation_permission', arguments: {} },
    }),
  );
  const req1 = parseToolPayload(await readMcpJson(req1Res));
  assert.equal(req1.ok, true);
  assert.equal(req1.status, 'pending');
  const rpcCallsAfterFirst = state.queries.filter((q) =>
    q.sql.includes('request_mcp_create_permission'),
  ).length;
  assert.equal(rpcCallsAfterFirst, 1);

  // 3. Second permission request deduplicates without inserting another row
  const req2Res = await app.fetch(
    mcpPostRequest({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'request_game_creation_permission', arguments: {} },
    }),
  );
  const req2 = parseToolPayload(await readMcpJson(req2Res));
  assert.equal(req2.ok, true);
  assert.equal(req2.status, 'pending');
  const rpcCallsAfterSecond = state.queries.filter((q) =>
    q.sql.includes('request_mcp_create_permission'),
  ).length;
  assert.equal(rpcCallsAfterSecond, 1);

  // 4. Approve grant -> create_game_draft saves & returns verified checksum receipt
  state.activeGrantId = GRANT_ID;
  const saveRes = await app.fetch(
    mcpPostRequest({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'create_game_draft', arguments: draftArgs },
    }),
  );
  const saved = parseToolPayload(await readMcpJson(saveRes));
  const expectedChecksum = createHash('sha256').update(VALID_KAPLAY_SOURCE, 'utf8').digest('hex');
  assert.equal(saved.ok, true);
  assert.equal(saved.ownerId, USER_ID);
  assert.equal(saved.checksum, expectedChecksum);
  assert.equal(saved.status, 'stored_validated');

  // 5. Same submissionId + same payload replays cleanly
  const retryRes = await app.fetch(
    mcpPostRequest({
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'create_game_draft', arguments: draftArgs },
    }),
  );
  const retried = parseToolPayload(await readMcpJson(retryRes));
  assert.equal(retried.ok, true);
  assert.equal(retried.gameId, saved.gameId);
  assert.equal(retried.revisionId, saved.revisionId);

  // 6. Same submissionId + changed payload fails with SUBMISSION_CONFLICT
  const conflictRes = await app.fetch(
    mcpPostRequest({
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: { name: 'create_game_draft', arguments: { ...draftArgs, title: 'Different Title' } },
    }),
  );
  const conflict = parseToolPayload(await readMcpJson(conflictRes));
  assert.equal(conflict.ok, false);
  assert.equal(conflict.error, 'SUBMISSION_CONFLICT');

  // 7. Revoking grant immediately blocks new creations
  state.activeGrantId = null;
  const revokedRes = await app.fetch(
    mcpPostRequest({
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: {
        name: 'create_game_draft',
        arguments: { ...draftArgs, submissionId: '55555555-5555-4555-8555-555555555555' },
      },
    }),
  );
  const revoked = parseToolPayload(await readMcpJson(revokedRes));
  assert.equal(revoked.ok, false);
  assert.equal(revoked.error, 'CREATION_PERMISSION_REQUIRED');

  // 8. Caller-supplied ownerId field is rejected by strict schema
  const spoofRes = await app.fetch(
    mcpPostRequest({
      jsonrpc: '2.0',
      id: 8,
      method: 'tools/call',
      params: {
        name: 'create_game_draft',
        arguments: { ...draftArgs, ownerId: '99999999-9999-4999-8999-999999999999' },
      },
    }),
  );
  const spoofRpc = await readMcpJson(spoofRes);
  const spoofResult = spoofRpc.result as { isError?: boolean } | undefined;
  assert.ok(spoofRpc.error || spoofResult?.isError === true);
});
