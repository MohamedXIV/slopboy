import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const root = resolve(import.meta.dirname, '..');

test('private preview build authenticates and verifies ownership before calling the shared build provider', async () => {
  const route = await readFile(
    resolve(root, 'apps/web/app/api/manage/games/[gameId]/preview-build/route.ts'),
    'utf8',
  );

  const auth = route.indexOf('const actor = await currentSubject()');
  const ownerQuery = route.indexOf('await sql.query(READ_LATEST_OWNED_SOURCE_SQL');
  const providerCall = route.indexOf('await runPrivateSourceBuild({');
  assert.ok(auth >= 0 && ownerQuery > auth && providerCall > ownerQuery);
  assert.ok(route.includes('!actor.emailVerified'));
  assert.ok(route.includes("g.owner_id = $1::uuid"));
  assert.ok(route.includes("g.visibility = 'private'"));
  assert.ok(route.includes("g.status = 'draft'"));
  assert.ok(route.includes("u.role <> 'system'"));
  assert.ok(route.includes('verifyPrivateSourceBundle(built.bundle)'));
  assert.ok(route.includes('PrivateSourceBuildProviderError'));
  assert.ok(!route.includes('runIsolatedPrivateSourceBuild'));
});

test('manual private-source validation uses only the inspected compiler fields and preserves save authorization', async () => {
  const route = await readFile(
    resolve(root, 'apps/web/server/private-source-request.ts'),
    'utf8',
  );

  const originGuard = route.indexOf('sameOriginMutation');
  const auth = route.indexOf('const actor = await currentSubject()');
  const submittedInput = route.indexOf('const submitted = input.content as');
  const providerCall = route.indexOf('await runPrivateSourceBuild(submitted)');
  const save = route.indexOf('saveValidatedPrivateSource(');

  assert.ok(originGuard >= 0 && auth > originGuard && submittedInput > auth);
  assert.ok(providerCall > submittedInput && save > providerCall);
  assert.doesNotMatch(route, /inspectPrivateSource\s*\(/);
  assert.doesNotMatch(route, /buildPrivateSourceBundle/);
  assert.match(route, /manifest:\s*\{/);
  assert.match(route, /engine:\s*\{/);\n  assert.match(route, /id:\s*PRIVATE_SOURCE_TEMPLATE\.id/);\n  assert.match(route, /version:\s*PRIVATE_SOURCE_TEMPLATE\.version/);
  assert.match(route, /deviceProfile:\s*PRIVATE_SOURCE_TEMPLATE\.deviceProfile/);
  assert.match(route, /entrypoint:\s*built\.bundle\.entrypoint/);
  assert.ok(route.includes('PrivateSourceBuildProviderError'));
  assert.ok(route.includes('executePrivateSourceSave'));
});
