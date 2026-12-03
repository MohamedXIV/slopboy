import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {V2_DEVICE_1000} from '../packages/hardware/src/v2.ts';
import {PRIVATE_SOURCE_TEMPLATE} from '../packages/cartridge/src/private-source.ts';
import {createMcpDraftWriter} from '../apps/web/server/mcp-draft-writer.ts';
import type {DraftSaveRequest} from '../packages/mcp/src/index.ts';
import type {SourceSaveCommand} from '../apps/web/server/private-source-save.ts';

const draft: DraftSaveRequest = {
  ownerId: randomUUID(), title: 'Space Game', engineId: PRIVATE_SOURCE_TEMPLATE.id,
  engineVersion: PRIVATE_SOURCE_TEMPLATE.version, deviceProfile: V2_DEVICE_1000.id,
  deviceRevision: V2_DEVICE_1000.revision, submissionId: randomUUID(),
  language: 'typescript', sourceCode: 'export default function setup() {}',
};

test('MCP adapter uses verified creator and shared source transaction with durable replay receipt', async () => {
  const calls: SourceSaveCommand[] = [];
  const writer = createMcpDraftWriter(async id => ({id, emailVerified: true}), async command => {
    calls.push(command);
    return {outcome: calls.length === 1 ? 'stored' : 'replayed',
      game_id: calls[0].newGameId, revision_id: calls[0].revisionId,
      checksum: createHash('sha256').update(command.source).digest('hex')};
  });
  const first = await writer(draft);
  assert.equal(first.ok, true);
  assert.deepEqual(await writer(draft), first);
  assert.equal(calls[0].actorId, draft.ownerId);
  assert.equal(calls[0].submission, draft.submissionId);
  assert.equal(calls[0].manifest.deviceProfile, draft.deviceProfile);
  assert.equal(calls[0].manifest.deviceRevision, V2_DEVICE_1000.revision);
  assert.equal(calls[1].manifest.deviceRevision, calls[0].manifest.deviceRevision);
  assert.equal(calls[0].metadata?.genre, 'Other');
  assert.equal(calls[0].fingerprint, calls[1].fingerprint);
});

test('MCP adapter denies mismatched identity, unverified email and incompatible source before storage', async () => {
  let calls = 0;
  const execute = async () => {calls++; return null;};
  for (const actor of [null, {id: randomUUID(), emailVerified: true}, {id: draft.ownerId, emailVerified: false}]) {
    assert.deepEqual(await createMcpDraftWriter(async () => actor, execute)(draft), {ok: false, error: 'FORBIDDEN'});
  }
  const writer = createMcpDraftWriter(async id => ({id, emailVerified: true}), execute);
  for (const invalid of [{deviceRevision: 'wrong'}, {engineId: 'phaser'}, {sourceCode: '<html/>'}]) {
    assert.equal((await writer({...draft, ...invalid})).ok, false);
  }
  assert.equal(calls, 0);
});

test('MCP adapter maps storage conflict and sanitizes provider failure', async () => {
  const resolve = async (id: string) => ({id, emailVerified: true});
  assert.deepEqual(await createMcpDraftWriter(resolve, async () => ({outcome: 'conflict'}))(draft),
    {ok: false, error: 'SUBMISSION_CONFLICT'});
  assert.deepEqual(await createMcpDraftWriter(resolve, async () => {throw new Error('private source');})(draft),
    {ok: false, error: 'PRIVATE_STORAGE_UNAVAILABLE'});
});
