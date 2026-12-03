import test from 'node:test';
import {createHash, randomUUID} from 'node:crypto';
import {V2_DEVICE_1000} from '../packages/hardware/src/v2.ts';
import assert from 'node:assert/strict';
import {
  getProtectedResourceMetadata,
  verifyAccessToken,
  createTestAccessToken,
  handleMcpHttpRequest,
  MCP_PROTOCOL_VERSION,
  MCP_SERVER_INFO,
  type TokenVerificationOptions,
  type McpServerOptions,
} from '../packages/mcp/src/index.ts';

const TEST_SECRET = 'super-secret-test-key-32-chars-long!';
const EXPECTED_ISSUER = 'https://auth.slopboy.com';
const EXPECTED_AUDIENCE = 'https://slopboy.com/api/mcp';

const DEFAULT_AUTH_CONFIG: TokenVerificationOptions = {
  expectedIssuer: EXPECTED_ISSUER,
  expectedAudience: EXPECTED_AUDIENCE,
  secretKey: TEST_SECRET,
  requiredScope: 'mcp:write',
};

test('RFC 9704 Protected Resource Metadata returns expected discovery JSON', () => {
  const metadata = getProtectedResourceMetadata({
    resourceUrl: 'https://slopboy.com/api/mcp',
    authServerUrl: 'https://auth.slopboy.com',
  });

  assert.equal(metadata.resource, 'https://slopboy.com/api/mcp');
  assert.deepEqual(metadata.authorization_servers, ['https://auth.slopboy.com']);
  assert.ok(metadata.scopes_supported.includes('mcp:read'));
  assert.ok(metadata.scopes_supported.includes('mcp:write'));
  assert.deepEqual(metadata.bearer_methods_supported, ['header']);
});

test('verifyAccessToken validates a well-formed signed JWT with matching claims', () => {
  const token = createTestAccessToken(
    {
      sub: 'usr_01931a2b-3c4d-7e8f-9012-3456789abcde',
      iss: EXPECTED_ISSUER,
      aud: EXPECTED_AUDIENCE,
      scope: 'mcp:read mcp:write',
      client_id: 'chatgpt-plugin',
    },
    TEST_SECRET
  );

  const result = verifyAccessToken(`Bearer ${token}`, DEFAULT_AUTH_CONFIG);
  assert.equal(result.ok, true);
  assert.ok(result.subject);
  assert.equal(result.subject.userId, 'usr_01931a2b-3c4d-7e8f-9012-3456789abcde');
  assert.equal(result.subject.clientId, 'chatgpt-plugin');
  assert.ok(result.subject.scopes.includes('mcp:write'));
  assert.ok(result.subject.scopes.includes('mcp:read'));
});

test('verifyAccessToken rejects missing or malformed Authorization header', () => {
  const missing = verifyAccessToken(null, DEFAULT_AUTH_CONFIG);
  assert.equal(missing.ok, false);
  assert.equal(missing.error?.status, 401);
  assert.equal(missing.error?.error, 'invalid_request');
  assert.ok(missing.error?.wwwAuthenticate.includes('invalid_request'));

  const badScheme = verifyAccessToken('Basic dXNlcjpwYXNz', DEFAULT_AUTH_CONFIG);
  assert.equal(badScheme.ok, false);
  assert.equal(badScheme.error?.status, 400);
  assert.equal(badScheme.error?.error, 'invalid_request');

  const malformed = verifyAccessToken('Bearer not.a.valid.jwt.token', DEFAULT_AUTH_CONFIG);
  assert.equal(malformed.ok, false);
  assert.equal(malformed.error?.status, 401);
  assert.equal(malformed.error?.error, 'invalid_token');
});

test('verifyAccessToken rejects tampered signature', () => {
  const token = createTestAccessToken(
    {
      sub: 'usr_123',
      iss: EXPECTED_ISSUER,
      aud: EXPECTED_AUDIENCE,
      scope: 'mcp:write',
    },
    TEST_SECRET
  );

  const result = verifyAccessToken(`Bearer ${token}`, {
    ...DEFAULT_AUTH_CONFIG,
    secretKey: 'wrong-secret-key-different-hash!',
  });

  assert.equal(result.ok, false);
  assert.equal(result.error?.status, 401);
  assert.equal(result.error?.error, 'invalid_token');
  assert.ok(result.error?.errorDescription.includes('Invalid token signature'));
});

test('verifyAccessToken rejects expired token (RFC 6750)', () => {
  const expiredToken = createTestAccessToken(
    {
      sub: 'usr_123',
      iss: EXPECTED_ISSUER,
      aud: EXPECTED_AUDIENCE,
      scope: 'mcp:write',
      expiresInSeconds: -60, // Expired 60s ago
    },
    TEST_SECRET
  );

  const result = verifyAccessToken(`Bearer ${expiredToken}`, DEFAULT_AUTH_CONFIG);
  assert.equal(result.ok, false);
  assert.equal(result.error?.status, 401);
  assert.equal(result.error?.error, 'invalid_token');
  assert.ok(result.error?.errorDescription.includes('expired'));
});

test('verifyAccessToken rejects issuer mismatch', () => {
  const badIssuerToken = createTestAccessToken(
    {
      sub: 'usr_123',
      iss: 'https://rogue-auth.example.com',
      aud: EXPECTED_AUDIENCE,
      scope: 'mcp:write',
    },
    TEST_SECRET
  );

  const result = verifyAccessToken(`Bearer ${badIssuerToken}`, DEFAULT_AUTH_CONFIG);
  assert.equal(result.ok, false);
  assert.equal(result.error?.status, 401);
  assert.ok(result.error?.errorDescription.includes('issuer mismatch'));
});

test('verifyAccessToken rejects audience mismatch (RFC 9068)', () => {
  const wrongAudienceToken = createTestAccessToken(
    {
      sub: 'usr_123',
      iss: EXPECTED_ISSUER,
      aud: 'https://other-service.example.com/api',
      scope: 'mcp:write',
    },
    TEST_SECRET
  );

  const result = verifyAccessToken(`Bearer ${wrongAudienceToken}`, DEFAULT_AUTH_CONFIG);
  assert.equal(result.ok, false);
  assert.equal(result.error?.status, 403);
  assert.equal(result.error?.error, 'invalid_token');
  assert.ok(result.error?.errorDescription.includes('audience mismatch'));
  assert.ok(result.error?.wwwAuthenticate.includes('resource="https://slopboy.com/api/mcp"'));
});

test('verifyAccessToken rejects insufficient scope with RFC 6750 403', () => {
  const readOnlyToken = createTestAccessToken(
    {
      sub: 'usr_123',
      iss: EXPECTED_ISSUER,
      aud: EXPECTED_AUDIENCE,
      scope: 'mcp:read', // Missing mcp:write
    },
    TEST_SECRET
  );

  const result = verifyAccessToken(`Bearer ${readOnlyToken}`, {
    ...DEFAULT_AUTH_CONFIG,
    requiredScope: 'mcp:write',
  });

  assert.equal(result.ok, false);
  assert.equal(result.error?.status, 403);
  assert.equal(result.error?.error, 'insufficient_scope');
  assert.ok(result.error?.wwwAuthenticate.includes('scope="mcp:write"'));
});

test('handleMcpHttpRequest responds to OPTIONS without wildcard CORS', async () => {
  const res = await handleMcpHttpRequest(
    {
      method: 'OPTIONS',
      headers: {},
      body: '',
    },
    { authConfig: DEFAULT_AUTH_CONFIG }
  );

  assert.equal(res.status, 204);
  assert.equal(res.headers['Access-Control-Allow-Origin'], undefined);
  assert.equal(res.headers.Allow, undefined);
});

test('handleMcpHttpRequest responds to GET with server information and discovery', async () => {
  const res = await handleMcpHttpRequest(
    {
      method: 'GET',
      headers: {},
      body: '',
    },
    { authConfig: DEFAULT_AUTH_CONFIG }
  );

  assert.equal(res.status, 200);
  const json = JSON.parse(res.body);
  assert.equal(json.status, 'ok');
  assert.equal(json.protocolVersion, MCP_PROTOCOL_VERSION);
  assert.equal(json.server.name, MCP_SERVER_INFO.name);
});

test('handleMcpHttpRequest processes initialize and ping JSON-RPC methods', async () => {
  const initRes = await handleMcpHttpRequest(
    {
      method: 'POST',
      headers: {},
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { clientInfo: { name: 'claude-desktop', version: '1.0' } },
      }),
    },
    { authConfig: DEFAULT_AUTH_CONFIG }
  );

  assert.equal(initRes.status, 200);
  const initJson = JSON.parse(initRes.body);
  assert.equal(initJson.result.protocolVersion, MCP_PROTOCOL_VERSION);
  assert.equal(initJson.result.serverInfo.name, 'slopboy-remote-mcp');

  const pingRes = await handleMcpHttpRequest(
    {
      method: 'POST',
      headers: {},
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'ping' }),
    },
    { authConfig: DEFAULT_AUTH_CONFIG }
  );

  assert.equal(pingRes.status, 200);
  const pingJson = JSON.parse(pingRes.body);
  assert.deepEqual(pingJson.result, {});
});

test('handleMcpHttpRequest lists tools without authentication', async () => {
  const res = await handleMcpHttpRequest(
    {
      method: 'POST',
      headers: {},
      body: JSON.stringify({ jsonrpc: '2.0', id: 10, method: 'tools/list' }),
    },
    { authConfig: DEFAULT_AUTH_CONFIG }
  );

  assert.equal(res.status, 200);
  const json = JSON.parse(res.body);
  assert.ok(Array.isArray(json.result.tools));
  assert.equal(json.result.tools.length, 7);

  const toolNames = json.result.tools.map((t: any) => t.name);
  assert.ok(toolNames.includes('list_supported_devices'));
  assert.ok(toolNames.includes('get_device_specs'));
  assert.ok(toolNames.includes('list_supported_engines'));
  assert.ok(toolNames.includes('get_engine_capabilities'));
  assert.ok(toolNames.includes('recommend_engine'));
  assert.ok(toolNames.includes('get_game_template'));
  assert.ok(toolNames.includes('validate_game_source'));
  assert.ok(!toolNames.includes('create_game_draft'), 'Do not advertise non-persistent writes');
});

test('handleMcpHttpRequest executes public discovery tools without authentication', async () => {
  // list_supported_engines
  const listRes = await handleMcpHttpRequest(
    {
      method: 'POST',
      headers: {},
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 11,
        method: 'tools/call',
        params: { name: 'list_supported_engines', arguments: {} },
      }),
    },
    { authConfig: DEFAULT_AUTH_CONFIG }
  );

  assert.equal(listRes.status, 200);
  const listJson = JSON.parse(listRes.body);
  const engines = JSON.parse(listJson.result.content[0].text);
  assert.equal(engines.length, 4);

  // recommend_engine
  const recRes = await handleMcpHttpRequest(
    {
      method: 'POST',
      headers: {},
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 12,
        method: 'tools/call',
        params: { name: 'recommend_engine', arguments: { prompt: 'space arcade shooter' } },
      }),
    },
    { authConfig: DEFAULT_AUTH_CONFIG }
  );

  assert.equal(recRes.status, 200);
  const recJson = JSON.parse(recRes.body);
  const recommendation = JSON.parse(recJson.result.content[0].text);
  assert.equal(recommendation.recommendedEngine, 'kaplay');
});

test('create_game_draft rejects unauthenticated or unauthorized callers', async () => {
  // 1. Missing Authorization header
  const unauthRes = await handleMcpHttpRequest(
    {
      method: 'POST',
      headers: {},
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 20,
        method: 'tools/call',
        params: {
          name: 'create_game_draft',
          arguments: {
            engineId: 'kaplay',
            title: 'My Game',
            sourceCode: 'export default function setup() {}',
          },
        },
      }),
    },
    { authConfig: DEFAULT_AUTH_CONFIG }
  );

  assert.equal(unauthRes.status, 401);
  assert.ok(unauthRes.headers['WWW-Authenticate']?.includes('invalid_request'));

  // 2. Token with insufficient scope (read-only)
  const readToken = createTestAccessToken(
    {
      sub: 'usr_attacker',
      iss: EXPECTED_ISSUER,
      aud: EXPECTED_AUDIENCE,
      scope: 'mcp:read',
    },
    TEST_SECRET
  );

  const scopeRes = await handleMcpHttpRequest(
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${readToken}` },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 21,
        method: 'tools/call',
        params: {
          name: 'create_game_draft',
          arguments: {
            engineId: 'kaplay',
            title: 'My Game',
            sourceCode: 'export default function setup() {}',
          },
        },
      }),
    },
    { authConfig: DEFAULT_AUTH_CONFIG }
  );

  assert.equal(scopeRes.status, 403);
  assert.ok(scopeRes.headers['WWW-Authenticate']?.includes('insufficient_scope'));
});

test('create_game_draft succeeds with valid OAuth token and enforces server-derived ownerId', async () => {
  const validToken = createTestAccessToken(
    {
      sub: 'usr_legitimate_creator_uuid_123',
      iss: EXPECTED_ISSUER,
      aud: EXPECTED_AUDIENCE,
      scope: 'mcp:write',
      client_id: 'claude-remote-connector',
    },
    TEST_SECRET
  );

  const validCode = `
import kaplay from 'kaplay';
export default function setupGame(kInit, canvas) {}
`;

  const savedDrafts: Array<Parameters<NonNullable<McpServerOptions['onSaveDraft']>>[0]> = [];
  const submissionId = randomUUID();
  const durableReceipt = {ok: true as const, gameId: randomUUID(), revisionId: randomUUID(), checksum: createHash('sha256').update(validCode).digest('hex')};
  const options: McpServerOptions = {
    authConfig: DEFAULT_AUTH_CONFIG,
    onSaveDraft: async draft => {
      savedDrafts.push(draft);
      return durableReceipt;
    },
  };
  const callDraft = (extra: Record<string, unknown> = {}) => handleMcpHttpRequest(
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${validToken}` },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 30,
        method: 'tools/call',
        params: {
          name: 'create_game_draft',
          arguments: { engineId: 'kaplay', title: 'Laser Asteroid', sourceCode: validCode, submissionId, language: 'typescript', deviceProfile: V2_DEVICE_1000.id, deviceRevision: V2_DEVICE_1000.revision, ...extra },
        },
      }),
    },
    options
  );

  for (const field of ['ownerId', 'userId']) {
    const spoofed = await callDraft({ [field]: 'usr_impersonated_victim' });
    assert.equal(spoofed.status, 200);
    assert.deepEqual(JSON.parse(spoofed.body).error.data, {
      code: 'INVALID_TOOL_ARGUMENTS',
      field: 'arguments',
    });
    assert.ok(!spoofed.body.includes('usr_impersonated_victim'));
    assert.equal(savedDrafts.length, 0);
  }

  const res = await callDraft();
  assert.equal(res.status, 200);
  const json = JSON.parse(res.body);
  const payload = JSON.parse(json.result.content[0].text);

  assert.equal(payload.ok, true);
  assert.equal(payload.title, 'Laser Asteroid');
  assert.equal(payload.status, 'stored_validated');
  assert.equal(payload.gameId, durableReceipt.gameId);
  assert.equal(payload.revisionId, durableReceipt.revisionId);
  assert.equal(payload.checksum, durableReceipt.checksum);

  // CRITICAL DEFENSE: ownerId MUST be derived from token sub, NOT user-supplied spoofed parameter!
  assert.equal(payload.ownerId, 'usr_legitimate_creator_uuid_123');
  assert.equal(savedDrafts.length, 1);
  assert.equal(savedDrafts[0].ownerId, 'usr_legitimate_creator_uuid_123');
  assert.equal(savedDrafts[0].title, 'Laser Asteroid');
  assert.equal(savedDrafts[0].submissionId, submissionId);
  assert.equal(savedDrafts[0].deviceRevision, V2_DEVICE_1000.revision);
  const replay = await callDraft();
  assert.deepEqual(JSON.parse(JSON.parse(replay.body).result.content[0].text), payload);
  assert.equal(savedDrafts[1].submissionId, submissionId);
  const wrongRevision = await callDraft({deviceRevision: 'wrong'});
  assert.equal(JSON.parse(JSON.parse(wrongRevision.body).result.content[0].text).error, 'UNSUPPORTED_DEVICE_REVISION');
  assert.equal(savedDrafts.length, 2);
});

test('draft creation is unavailable without a durable persistence handler even with valid token', async () => {
  const token = createTestAccessToken({
    sub: 'usr_test', iss: EXPECTED_ISSUER, aud: EXPECTED_AUDIENCE,
    scope: 'mcp:write',
  }, TEST_SECRET);
  const result = await handleMcpHttpRequest({
    method: 'POST', headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 42, method: 'tools/call',
      params: { name: 'create_game_draft', arguments: {
        title: 'Fake Success', engineId: 'kaplay', sourceCode: 'export default function game() {}',
      } } }),
  }, { authConfig: DEFAULT_AUTH_CONFIG });
  assert.equal(result.status, 503);
  assert.equal(JSON.parse(result.body).error.code, -32003);
});

test('draft creation is only advertised when auth and persistent storage are both configured', async () => {
  const result = await handleMcpHttpRequest({
    method: 'POST', headers: {},
    body: JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'tools/list' }),
  }, { authConfig: DEFAULT_AUTH_CONFIG, onSaveDraft: async () => ({ok: false as const, error: 'PRIVATE_STORAGE_UNAVAILABLE' as const}) });
  assert.ok(JSON.parse(result.body).result.tools.some((t: {name:string}) => t.name === 'create_game_draft'));
});

test('JWT verifier rejects unsupported algorithm headers before signature validation', () => {
  const token = createTestAccessToken({
    sub: 'usr_test', iss: EXPECTED_ISSUER, aud: EXPECTED_AUDIENCE, scope: 'mcp:write',
  }, TEST_SECRET);
  const segments = token.split('.');
  const fakeHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'at+jwt' })).toString('base64url');
  const result = verifyAccessToken(`Bearer ${fakeHeader}.${segments[1]}.${segments[2]}`, DEFAULT_AUTH_CONFIG);
  assert.equal(result.ok, false);
  assert.ok(result.error?.errorDescription.includes('Unsupported JWT algorithm'));
});
