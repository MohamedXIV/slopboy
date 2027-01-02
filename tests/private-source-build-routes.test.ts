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
  const inspection = route.indexOf('const content = inspectPrivateSource(input.content)');
  const providerCall = route.indexOf('await runPrivateSourceBuild({');
  const save = route.indexOf('saveValidatedPrivateSource(');

  assert.ok(originGuard >= 0 && auth > originGuard && inspection > auth);
  assert.ok(providerCall > inspection && save > providerCall);
  const providerBlock = route.slice(providerCall, route.indexOf('});', providerCall) + 3);
  assert.match(providerBlock, /engine:\s*content\.manifest\.engine\.id/);
  assert.match(providerBlock, /version:\s*content\.manifest\.engine\.version/);
  assert.match(providerBlock, /language:\s*content\.language/);
  assert.match(providerBlock, /source:\s*content\.source/);
  assert.doesNotMatch(providerBlock, /actor|gameId|DATABASE_URL|submission/);
  assert.ok(route.includes('PrivateSourceBuildProviderError'));
  assert.ok(route.includes('executePrivateSourceSave'));
  assert.ok(!route.includes('buildPrivateSourceBundle'));
});
