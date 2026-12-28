/**
 * End-to-End Three-Client Account-Connected MCP Creation Flow (#30).
 *
 * Proves the complete cross-client lifecycle across Gemini Web, ChatGPT, and Claude
 * using the same authenticated Slopboy account:
 * - OAuth 2.1 resource-bound Bearer tokens per client
 * - Explicit active device discovery and concept-device rejection
 * - Engine/template discovery and server-side validation
 * - Private draft creation (not in public catalog)
 * - Cross-client continuation as new immutable revisions on the same gameId
 * - Cross-account isolation and isolated build verification
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash, randomUUID} from 'node:crypto';
import {
  createTestAccessToken,
  handleMcpHttpRequest,
  type McpServerOptions,
} from '../packages/mcp/src/index.ts';
import {PRIVATE_SOURCE_TEMPLATE} from '../packages/cartridge/src/private-source.ts';
import {buildPrivateSourceBundle} from '../packages/cartridge/src/isolated-builder.ts';
import {createMcpDraftWriter} from '../apps/web/server/mcp-draft-writer.ts';
import type {SourceSaveCommand} from '../apps/web/server/private-source-save.ts';

const ISSUER = 'https://auth.slopboy.example';
const AUDIENCE = 'https://slopboy.example/api/mcp';
const SECRET = 'three-client-mcp-oauth-test-secret-0123456789abcdef';

interface StoredGame {
  readonly id: string;
  readonly ownerId: string;
  readonly title: string;
  readonly visibility: 'private' | 'public';
  readonly status: 'draft' | 'published';
  readonly revisions: Array<{
    readonly revisionId: string;
    readonly source: string;
    readonly checksum: string;
  }>;
}

function createInMemoryDraftPersistence() {
  const games = new Map<string, StoredGame>();
  const submissions = new Map<string, {
    readonly actorId: string;
    readonly gameId: string;
    readonly revisionId: string;
    readonly checksum: string;
    readonly fingerprint: string;
  }>();

  const execute = async (command: SourceSaveCommand) => {
    const existingSubmission = submissions.get(`${command.actorId}:${command.submission}`);
    if (existingSubmission) {
      if (existingSubmission.fingerprint !== command.fingerprint) {
        return {outcome: 'conflict'};
      }
      return {
        outcome: 'replayed',
        game_id: existingSubmission.gameId,
        revision_id: existingSubmission.revisionId,
        checksum: existingSubmission.checksum,
      };
    }

    const checksum = createHash('sha256').update(command.source, 'utf8').digest('hex');

    if (command.gameId === null) {
      const game: StoredGame = {
        id: command.newGameId,
        ownerId: command.actorId,
        title: command.metadata?.title ?? 'Untitled',
        visibility: 'private',
        status: 'draft',
        revisions: [{revisionId: command.revisionId, source: command.source, checksum}],
      };
      games.set(game.id, game);
      submissions.set(`${command.actorId}:${command.submission}`, {
        actorId: command.actorId,
        gameId: game.id,
        revisionId: command.revisionId,
        checksum,
        fingerprint: command.fingerprint,
      });
      return {outcome: 'stored', game_id: game.id, revision_id: command.revisionId, checksum};
    }

    const existingGame = games.get(command.gameId);
    if (!existingGame || existingGame.ownerId !== command.actorId || existingGame.visibility !== 'private') {
      return {outcome: 'not_found'};
    }

    existingGame.revisions.push({revisionId: command.revisionId, source: command.source, checksum});
    submissions.set(`${command.actorId}:${command.submission}`, {
      actorId: command.actorId,
      gameId: existingGame.id,
      revisionId: command.revisionId,
      checksum,
      fingerprint: command.fingerprint,
    });
    return {outcome: 'stored', game_id: existingGame.id, revision_id: command.revisionId, checksum};
  };

  return {games, execute};
}

async function callMcpTool(
  options: McpServerOptions,
  token: string | undefined,
  name: string,
  args: Record<string, unknown>,
) {
  const res = await handleMcpHttpRequest({
    method: 'POST',
    headers: token ? {authorization: `Bearer ${token}`} : {},
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: randomUUID(),
      method: 'tools/call',
      params: {name, arguments: args},
    }),
  }, options);
  const rpc = JSON.parse(res.body) as {
    result?: {content?: Array<{type: string; text: string}>};
    error?: {code: number; message: string; data?: Record<string, unknown>};
  };
  return {
    status: res.status,
    rpc,
    payload: rpc.result?.content?.[0]?.text ? JSON.parse(rpc.result.content[0].text) as Record<string, unknown> : null,
  };
}

test('Gemini Web, ChatGPT, and Claude share one Slopboy account with cross-client revision continuation and owner isolation', async () => {
  const accountA = randomUUID();
  const accountB = randomUUID();
  const persistence = createInMemoryDraftPersistence();

  const onSaveDraft = createMcpDraftWriter(
    async subjectId => (subjectId === accountA || subjectId === accountB ? {id: subjectId, emailVerified: true} : null),
    persistence.execute,
  );
  const serverOptions: McpServerOptions = {
    authConfig: {
      expectedIssuer: ISSUER,
      expectedAudience: AUDIENCE,
      secretKey: SECRET,
    },
    onSaveDraft,
  };

  const geminiTokenA = createTestAccessToken({
    sub: accountA, iss: ISSUER, aud: AUDIENCE, scope: 'mcp:read mcp:write', client_id: 'gemini-web-connector',
  }, SECRET);
  const chatgptTokenA = createTestAccessToken({
    sub: accountA, iss: ISSUER, aud: AUDIENCE, scope: 'mcp:read mcp:write', client_id: 'chatgpt-custom-connector',
  }, SECRET);
  const claudeTokenA = createTestAccessToken({
    sub: accountA, iss: ISSUER, aud: AUDIENCE, scope: 'mcp:read mcp:write', client_id: 'claude-remote-mcp',
  }, SECRET);
  const claudeTokenB = createTestAccessToken({
    sub: accountB, iss: ISSUER, aud: AUDIENCE, scope: 'mcp:read mcp:write', client_id: 'claude-remote-mcp',
  }, SECRET);

  // --- Client 1: Gemini Web discovers active device, engine, template, validates, and creates initial draft ---
  const devicesRes = await callMcpTool(serverOptions, geminiTokenA, 'list_supported_devices', {});
  assert.equal(devicesRes.status, 200);
  const devices = devicesRes.payload as unknown as Array<{id: string; revision: string}>;
  assert.ok(devices.some(d => d.id === 'slopboy-1000'));
  assert.ok(!devices.some(d => d.id === 'wide-slab'));

  const specRes = await callMcpTool(serverOptions, geminiTokenA, 'get_device_specs', {deviceProfile: 'slopboy-1000'});
  assert.equal(specRes.status, 200);
  const deviceRevision = String(specRes.payload!.revision);

  // Concept/unavailable device is rejected
  const badDeviceRes = await callMcpTool(serverOptions, geminiTokenA, 'get_device_specs', {deviceProfile: 'slopboy-concept-xl'});
  assert.equal(badDeviceRes.rpc.error?.code, -32602);

  const templateRes = await callMcpTool(serverOptions, geminiTokenA, 'get_game_template', {
    engineId: 'kaplay', title: 'Astro Runner', deviceProfile: 'slopboy-1000',
  });
  assert.equal(templateRes.status, 200);
  assert.ok(templateRes.payload!.manifest);

  // Reject HTML shell before draft creation
  const htmlValidation = await callMcpTool(serverOptions, geminiTokenA, 'validate_game_source', {
    engineId: 'kaplay', sourceCode: '<!doctype html><html><script>alert(1)</script></html>',
  });
  assert.equal(htmlValidation.payload!.valid, false);

  const rev1Source = `import kaplay from 'kaplay';
export default function setup(init: typeof kaplay) {
  const k = init();
  let score = 0;
  return { update() { score += 1; return k; } };
}`;
  const rev1Submission = randomUUID();
  const rev1Res = await callMcpTool(serverOptions, geminiTokenA, 'create_game_draft', {
    engineId: PRIVATE_SOURCE_TEMPLATE.id,
    title: 'Astro Runner',
    sourceCode: rev1Source,
    deviceProfile: 'slopboy-1000',
    deviceRevision,
    submissionId: rev1Submission,
    language: 'typescript',
  });
  assert.equal(rev1Res.status, 200);
  assert.equal(rev1Res.payload!.ok, true);
  assert.equal(rev1Res.payload!.ownerId, accountA);
  assert.equal(rev1Res.payload!.isContinuation, false);
  assert.equal(rev1Res.payload!.status, 'stored_validated');

  const gameId = String(rev1Res.payload!.gameId);
  const rev1Id = String(rev1Res.payload!.revisionId);
  const stored = persistence.games.get(gameId);
  assert.ok(stored);
  assert.equal(stored.visibility, 'private');
  assert.equal(stored.status, 'draft');
  assert.equal(stored.revisions.length, 1);

  // --- Client 2: ChatGPT continues the same game as revision #2 ---
  const rev2Source = `import kaplay from 'kaplay';
export default function setup(init: typeof kaplay) {
  const k = init();
  let score = 10;
  return { update() { score += 2; return k; } };
}`;
  const rev2Submission = randomUUID();
  const rev2Res = await callMcpTool(serverOptions, chatgptTokenA, 'create_game_draft', {
    engineId: PRIVATE_SOURCE_TEMPLATE.id,
    title: 'Astro Runner',
    gameId,
    sourceCode: rev2Source,
    deviceProfile: 'slopboy-1000',
    deviceRevision,
    submissionId: rev2Submission,
    language: 'typescript',
  });
  assert.equal(rev2Res.status, 200);
  assert.equal(rev2Res.payload!.ok, true);
  assert.equal(rev2Res.payload!.gameId, gameId);
  assert.equal(rev2Res.payload!.isContinuation, true);
  assert.notEqual(rev2Res.payload!.revisionId, rev1Id);
  assert.equal(rev2Res.payload!.checksum, createHash('sha256').update(rev2Source).digest('hex'));
  assert.equal(stored.revisions.length, 2);

  // Idempotent retry on ChatGPT returns exact same revision
  const rev2Replay = await callMcpTool(serverOptions, chatgptTokenA, 'create_game_draft', {
    engineId: PRIVATE_SOURCE_TEMPLATE.id,
    title: 'Astro Runner',
    gameId,
    sourceCode: rev2Source,
    deviceProfile: 'slopboy-1000',
    deviceRevision,
    submissionId: rev2Submission,
    language: 'typescript',
  });
  assert.equal(rev2Replay.payload!.revisionId, rev2Res.payload!.revisionId);
  assert.equal(stored.revisions.length, 2);

  // --- Client 3: Claude enforces owner isolation (Account B denied) and continues as revision #3 for Account A ---
  const hijackRes = await callMcpTool(serverOptions, claudeTokenB, 'create_game_draft', {
    engineId: PRIVATE_SOURCE_TEMPLATE.id,
    title: 'Hijacked',
    gameId,
    sourceCode: rev2Source,
    deviceProfile: 'slopboy-1000',
    deviceRevision,
    submissionId: randomUUID(),
    language: 'typescript',
  });
  assert.equal(hijackRes.status, 200);
  assert.equal(hijackRes.payload!.ok, false);
  assert.equal(hijackRes.payload!.error, 'NOT_FOUND');
  assert.equal(stored.revisions.length, 2);

  const rev3Source = `import kaplay from 'kaplay';
export default function setup(init: typeof kaplay) {
  const k = init();
  let score = 25;
  return { update() { score += 5; return k; } };
}`;
  const rev3Res = await callMcpTool(serverOptions, claudeTokenA, 'create_game_draft', {
    engineId: PRIVATE_SOURCE_TEMPLATE.id,
    title: 'Astro Runner',
    gameId,
    sourceCode: rev3Source,
    deviceProfile: 'slopboy-1000',
    deviceRevision,
    submissionId: randomUUID(),
    language: 'typescript',
  });
  assert.equal(rev3Res.status, 200);
  assert.equal(rev3Res.payload!.ok, true);
  assert.equal(rev3Res.payload!.gameId, gameId);
  assert.equal(rev3Res.payload!.isContinuation, true);
  assert.equal(stored.revisions.length, 3);

  // --- Isolated build gate (#32) produces a deterministic bundle from the saved revision ---
  const built = buildPrivateSourceBundle({
    engine: PRIVATE_SOURCE_TEMPLATE.id,
    version: PRIVATE_SOURCE_TEMPLATE.version,
    language: 'typescript',
    source: rev3Source,
  });
  assert.equal(built.status, 'ready');
  assert.match(built.bundle.bundleDigest, /^[0-9a-f]{64}$/);
});
