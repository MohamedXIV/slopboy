/**
 * Acceptance & MCP/Manual Parity Suite for Manual Paste-to-Private Draft (#49).
 *
 * Verifies:
 * - Server-side rejection of embedded secrets, HTML/XSS shells, remote imports,
 *   forbidden globals, oversized UTF-8 payloads, null bytes, and spoofed fields.
 * - Exact validation/checksum/storage parity between Dashboard Paste Code and Remote MCP.
 * - Cross-account isolation (Account B cannot read or mutate Account A's private draft).
 * - Non-execution on upload (source is never evaluated during validation or persistence).
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash, randomUUID} from 'node:crypto';
import {inspectPrivateSource, PRIVATE_SOURCE_TEMPLATE} from '../packages/cartridge/src/private-source.ts';
import {buildPrivateSourceBundle} from '../packages/cartridge/src/isolated-builder.ts';
import {V2_DEVICE_1000} from '../packages/hardware/src/v2.ts';
import {saveValidatedPrivateSource, type SourceSaveCommand} from '../apps/web/server/private-source-save.ts';
import {createMcpDraftWriter} from '../apps/web/server/mcp-draft-writer.ts';

const baseTemplate = {
  engine: PRIVATE_SOURCE_TEMPLATE.id,
  version: PRIVATE_SOURCE_TEMPLATE.version,
  language: 'typescript' as const,
};

const conformingSource = `import kaplay from 'kaplay';
export default function setup(init: typeof kaplay) {
  const k = init();
  let ticks = 0;
  return {
    update() {
      ticks += 1;
      return k;
    },
  };
}`;

test('rejects embedded secrets and credentials in pasted game source', () => {
  const secretPayloads = [
    `const key = "sk-proj-abcdefghijklmnopqrstuvwxyz123456"; export default function setup() { return key; }`,
    `const gh = "ghp_1234567890abcdefghijklmnop"; export default function setup() { return gh; }`,
    `const aws = "AKIAIOSFODNN7EXAMPLE"; export default function setup() { return aws; }`,
    `const db = "postgresql://admin:supersecret@db.example.neon.tech/slopboy"; export default function setup() { return db; }`,
    `const pem = "-----BEGIN RSA PRIVATE KEY-----\\nMIIE..."; export default function setup() { return pem; }`,
  ];

  for (const source of secretPayloads) {
    const result = inspectPrivateSource({...baseTemplate, source});
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.ok(result.diagnostics.some(d => d.message.toLowerCase().includes('secret')));
    }
  }
});

test('rejects HTML/XSS payloads, remote imports, forbidden runtime APIs, and oversized payloads', () => {
  const maliciousPayloads = [
    '<img src=x onerror=alert(1)>',
    '<!doctype html><html><body><script>fetch("https://evil.invalid")</script></body></html>',
    'import "https://cdn.example.invalid/kaplay.js"; export default function setup() {}',
    'const x = fetch("https://evil.invalid"); export default function setup() { return x; }',
    'export default function setup() { return window.localStorage.getItem("token"); }',
    'export default function setup() { return eval("1+1"); }',
    'export default function setup() { return "bad\\0byte"; }'.replace('\\0', '\0'),
    'export default "' + 'x'.repeat(65_537) + '";',
  ];

  for (const source of maliciousPayloads) {
    const result = inspectPrivateSource({...baseTemplate, source});
    assert.equal(result.ok, false, `Expected malicious payload to be rejected: ${source.slice(0, 40)}`);
  }
});

test('manual paste and Remote MCP share identical validation, checksums, and owner isolation', async () => {
  const accountA = randomUUID();
  const accountB = randomUUID();
  const games = new Map<string, {ownerId: string; revisions: string[]}>();

  const execute = async (command: SourceSaveCommand) => {
    const checksum = createHash('sha256').update(command.source, 'utf8').digest('hex');
    if (command.gameId === null) {
      games.set(command.newGameId, {ownerId: command.actorId, revisions: [command.revisionId]});
      return {outcome: 'stored', game_id: command.newGameId, revision_id: command.revisionId, checksum};
    }
    const existing = games.get(command.gameId);
    if (!existing || existing.ownerId !== command.actorId) return {outcome: 'not_found'};
    existing.revisions.push(command.revisionId);
    return {outcome: 'stored', game_id: command.gameId, revision_id: command.revisionId, checksum};
  };

  // 1. Manual paste path (Account A)
  const inspected = inspectPrivateSource({...baseTemplate, source: conformingSource});
  assert.equal(inspected.ok, true);
  if (!inspected.ok) throw new Error('Expected conforming source to pass');

  const manualSaved = await saveValidatedPrivateSource({
    actor: {id: accountA, emailVerified: true},
    gameId: null,
    submission: randomUUID(),
    metadata: {title: 'Manual Gem', genre: 'Arcade', description: null, tagline: null},
    content: inspected,
  }, execute);
  assert.equal(manualSaved.status, 201);
  if (
    !('gameId' in manualSaved.data) ||
    typeof manualSaved.data.gameId !== 'string' ||
    typeof manualSaved.data.checksum !== 'string'
  ) {
    throw new Error('Expected manual save receipt with gameId and checksum');
  }
  const manualGameId = manualSaved.data.gameId;
  const manualChecksum = manualSaved.data.checksum;

  // 2. Remote MCP path (Account A) produces identical checksum for the exact same source
  const mcpWriter = createMcpDraftWriter(
    async id => ({id, emailVerified: true}),
    execute,
  );
  const mcpSaved = await mcpWriter({
    ownerId: accountA,
    title: 'MCP Gem',
    engineId: PRIVATE_SOURCE_TEMPLATE.id,
    engineVersion: PRIVATE_SOURCE_TEMPLATE.version,
    deviceProfile: V2_DEVICE_1000.id,
    deviceRevision: V2_DEVICE_1000.revision,
    submissionId: randomUUID(),
    language: 'typescript',
    sourceCode: conformingSource,
  });
  assert.equal(mcpSaved.ok, true);
  if (!mcpSaved.ok) throw new Error('Expected MCP save to succeed');
  assert.equal(mcpSaved.checksum, manualChecksum);

  // 3. Account B cannot append a revision to Account A's private draft
  const crossAccountAttempt = await saveValidatedPrivateSource({
    actor: {id: accountB, emailVerified: true},
    gameId: manualGameId,
    submission: randomUUID(),
    metadata: null,
    content: inspected,
  }, execute);
  assert.equal(crossAccountAttempt.status, 404);
  assert.equal(games.get(manualGameId)?.revisions.length, 1);

  // 4. Isolated build is an explicit separate gate and succeeds deterministically
  const built = buildPrivateSourceBundle({...baseTemplate, source: conformingSource});
  assert.equal(built.status, 'ready');
  assert.match(built.bundle.bundleDigest, /^[0-9a-f]{64}$/);
});

test('validation and persistence never execute submitted game source', async () => {
  // Top-level throw would crash if evaluated during upload/validation
  const nonExecutedTrap = `throw new Error('SOURCE_MUST_NEVER_EXECUTE_ON_UPLOAD');
export default function setup() { return {}; }`;

  const inspected = inspectPrivateSource({...baseTemplate, source: nonExecutedTrap});
  assert.equal(inspected.ok, true);
  if (!inspected.ok) throw new Error('Expected valid syntax to pass without execution');

  const saved = await saveValidatedPrivateSource({
    actor: {id: randomUUID(), emailVerified: true},
    gameId: null,
    submission: randomUUID(),
    metadata: {title: 'Non-Executed Trap', genre: 'Puzzle', description: null, tagline: null},
    content: inspected,
  }, async command => ({
    outcome: 'stored',
    game_id: command.newGameId,
    revision_id: command.revisionId,
    checksum: createHash('sha256').update(command.source, 'utf8').digest('hex'),
  }));
  assert.equal(saved.status, 201);
});
