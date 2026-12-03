import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash, randomUUID} from 'node:crypto';
import {inspectPrivateSource, PRIVATE_SOURCE_TEMPLATE} from '../packages/cartridge/src/private-source.ts';
import {saveValidatedPrivateSource, type PrivateSourceSave, type SourceSaveCommand} from '../apps/web/server/private-source-save.ts';
import {PLATFORM_OWNER_ID} from '../apps/web/server/game-ownership.ts';

const content = inspectPrivateSource({engine: 'kaplay', version: PRIVATE_SOURCE_TEMPLATE.version,
  language: 'typescript', source: 'export default function setup() {}'});
assert.ok(content.ok);
const input: PrivateSourceSave = {
  actor: {id: randomUUID(), emailVerified: true}, gameId: null, submission: randomUUID(),
  metadata: {title: 'Tiny Game', genre: 'Arcade', description: null, tagline: null}, content,
};
const checksum = createHash('sha256').update(content.source).digest('hex');

test('shared save boundary preserves dashboard fingerprint and returns durable receipt on replay', async () => {
  const calls: SourceSaveCommand[] = [];
  const first = await saveValidatedPrivateSource(input, async command => {
    calls.push(command);
    return {outcome: 'stored', game_id: command.newGameId, revision_id: command.revisionId, checksum};
  });
  const replay = await saveValidatedPrivateSource(input, async command => {
    calls.push(command);
    return {outcome: 'replayed', game_id: calls[0].newGameId, revision_id: calls[0].revisionId, checksum};
  });
  assert.equal(first.status, 201);
  assert.equal(replay.status, 200);
  assert.deepEqual(first.data, replay.data);
  assert.equal(calls[0].actorId, input.actor.id);
  assert.equal(calls[0].platformId, PLATFORM_OWNER_ID);
  assert.equal(calls[0].submission, calls[1].submission);
  assert.equal(calls[0].fingerprint, calls[1].fingerprint);
  assert.equal(calls[0].fingerprint, createHash('sha256').update(JSON.stringify(
    [input.gameId, input.metadata, input.content.manifest, input.content.language, input.content.source])).digest('hex'));
  assert.notEqual(calls[0].revisionId, calls[1].revisionId);
});

test('shared save rejects unverified/system actors and malformed submission before persistence', async () => {
  let count = 0;
  const execute = async () => { count++; return {}; };
  for (const actor of [{...input.actor, emailVerified: false},
    {id: PLATFORM_OWNER_ID, emailVerified: true}, {id: 'invalid', emailVerified: true}]) {
    assert.equal((await saveValidatedPrivateSource({...input, actor}, execute)).status, 403);
  }
  assert.equal((await saveValidatedPrivateSource({...input, submission: 'invalid'}, execute)).status, 400);
  assert.equal((await saveValidatedPrivateSource({...input, metadata: null}, execute)).status, 400);
  assert.equal(count, 0);
});

test('shared save maps durable rejection outcomes and fails closed on invalid receipts', async () => {
  for (const [outcome,status] of [['quota',429],['conflict',409],['forbidden',403],['not_found',404]] as const) {
    assert.equal((await saveValidatedPrivateSource(input, async () => ({outcome}))).status, status);
  }
  for (const execute of [
    async () => undefined,
    async () => ({outcome: 'stored'}),
    async (command: SourceSaveCommand) => ({outcome: 'stored', game_id: randomUUID(), revision_id: command.revisionId, checksum}),
    async (command: SourceSaveCommand) => ({outcome: 'stored', game_id: command.newGameId, revision_id: command.revisionId, checksum: '0'.repeat(64)}),
    async () => { throw new Error('private provider payload'); },
  ]) {
    const failed = await saveValidatedPrivateSource(input, execute);
    assert.deepEqual(failed, {status: 503, data: {error: 'PRIVATE_STORAGE_UNAVAILABLE'}});
  }
});
