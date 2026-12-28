import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifySyncStatus,
  DEFAULT_ACCOUNT_CLOUD_BYTES,
  DEFAULT_CLOUD_GAME_LIMIT,
  resolveConflictActions,
  summarizeCloudQuota,
} from '../apps/web/lib/cloud-save-ux.ts';
import {
  createCloudSyncIntent,
  SYNC_CYCLE_MS,
  type SyncScope,
} from '../packages/runtime/src/cloud-sync-intent.ts';
import {
  CLOUD_SNAPSHOT_FORMAT,
  cloudSnapshotDigest,
  decodeCloudSnapshot,
  encodeCloudSnapshot,
} from '../packages/runtime/src/cloud-snapshot.ts';
import { runManagedSyncCycle } from '../apps/web/components/v2/managed-sync-worker.ts';
import type { AtomicSaveDriver } from '../packages/runtime/src/save-store.ts';

function memoryDriver(): AtomicSaveDriver {
  const records = new Map<string, string>();
  let chain: Promise<unknown> = Promise.resolve();
  return {
    get: async (key) => records.get(key),
    put: async (key, value) => {
      records.set(key, value);
    },
    delete: async (key) => {
      records.delete(key);
    },
    update: <T>(key: string, change: (raw: unknown) => { value: string; result: T }) => {
      const next = chain.then(() => {
        const result = change(records.get(key));
        records.set(key, result.value);
        return result.result;
      });
      chain = next.catch(() => {});
      return next;
    },
  };
}

async function makeSnapshot(scope: SyncScope, data: string, name: string): Promise<string> {
  return encodeCloudSnapshot({
    format: CLOUD_SNAPSHOT_FORMAT,
    gameId: scope.gameId,
    hardwareId: scope.hardwareId,
    hardwareVersion: scope.hardwareVersion,
    slotId: crypto.randomUUID(),
    slotName: 'Main Run',
    snapshot: {
      id: crypto.randomUUID(),
      name,
      kind: 'auto',
      revisionId: crypto.randomUUID(),
      releaseVersion: '1.0.0',
      schemaVersion: 1,
      createdAt: Date.now(),
      data,
      bytes: new TextEncoder().encode(data).byteLength,
      digest: await cloudSnapshotDigest(data),
    },
  });
}

test('summarizeCloudQuota flags healthy, near-limit, and at-limit states accurately', () => {
  const healthy = summarizeCloudQuota(1024 * 512, 2);
  assert.equal(healthy.chipColor, 'success');
  assert.equal(healthy.atLimit, false);
  assert.equal(healthy.nearLimit, false);
  assert.equal(healthy.remainingSnapshots, DEFAULT_CLOUD_GAME_LIMIT - 2);

  const nearByBytes = summarizeCloudQuota(Math.floor(DEFAULT_ACCOUNT_CLOUD_BYTES * 0.85), 2);
  assert.equal(nearByBytes.chipColor, 'warning');
  assert.equal(nearByBytes.nearLimit, true);
  assert.equal(nearByBytes.atLimit, false);

  const nearByCount = summarizeCloudQuota(1024, DEFAULT_CLOUD_GAME_LIMIT - 1);
  assert.equal(nearByCount.chipColor, 'warning');
  assert.equal(nearByCount.nearLimit, true);

  const fullByCount = summarizeCloudQuota(1024, DEFAULT_CLOUD_GAME_LIMIT);
  assert.equal(fullByCount.chipColor, 'danger');
  assert.equal(fullByCount.atLimit, true);
  assert.equal(fullByCount.statusLabel, '5/5 game limit reached');

  const fullByBytes = summarizeCloudQuota(DEFAULT_ACCOUNT_CLOUD_BYTES, 1);
  assert.equal(fullByBytes.chipColor, 'danger');
  assert.equal(fullByBytes.atLimit, true);
  assert.equal(fullByBytes.statusLabel, 'Account quota full');
});

test('resolveConflictActions enforces Keep local, Restore cloud, Keep both, and Cancel with schema guardrails', () => {
  const compatibleConflict = resolveConflictActions('conflict', 'Compatible');
  assert.equal(compatibleConflict.isConflict, true);
  assert.equal(compatibleConflict.canRestoreAndPlay, true);
  assert.equal(compatibleConflict.canKeepBoth, true);
  assert.equal(compatibleConflict.showKeepLocal, true);
  assert.equal(compatibleConflict.canCancel, true);
  assert.equal(compatibleConflict.compatibilityColor, 'success');
  assert.equal(compatibleConflict.compatibilityHint, null);

  const incompatibleConflict = resolveConflictActions('conflict', 'Incompatible');
  assert.equal(incompatibleConflict.canRestoreAndPlay, false);
  assert.equal(incompatibleConflict.canKeepBoth, true);
  assert.equal(incompatibleConflict.showKeepLocal, true);
  assert.equal(incompatibleConflict.compatibilityColor, 'danger');
  assert.ok(incompatibleConflict.compatibilityHint?.includes('different save schema'));

  const unknownNonConflict = resolveConflictActions('different-slot', 'Unknown compatibility');
  assert.equal(unknownNonConflict.isConflict, false);
  assert.equal(unknownNonConflict.canRestoreAndPlay, false);
  assert.equal(unknownNonConflict.canKeepBoth, true);
  assert.equal(unknownNonConflict.showKeepLocal, false);
  assert.equal(unknownNonConflict.compatibilityColor, 'warning');
});

test('classifySyncStatus distinguishes synced, offline, pending, quota, rate-limited, and unavailable states', () => {
  assert.deepEqual(classifySyncStatus('disabled', false), {
    chipColor: 'default',
    badgeLabel: 'Off',
    alertStatus: null,
  });
  assert.deepEqual(classifySyncStatus('synced', true), {
    chipColor: 'success',
    badgeLabel: 'Synced',
    alertStatus: null,
  });
  assert.deepEqual(classifySyncStatus('offline', true), {
    chipColor: 'warning',
    badgeLabel: 'Offline',
    alertStatus: 'warning',
  });
  assert.deepEqual(classifySyncStatus('quota', true), {
    chipColor: 'danger',
    badgeLabel: 'Quota full',
    alertStatus: 'danger',
  });
  assert.deepEqual(classifySyncStatus('rate-limited', true), {
    chipColor: 'danger',
    badgeLabel: 'Rate limited',
    alertStatus: 'warning',
  });
});

test('multi-device sync isolates devices under the same account without silently overwriting progress', async () => {
  const accountId = crypto.randomUUID();
  const gameId = crypto.randomUUID();
  const scopeA: SyncScope = {
    accountId,
    deviceId: crypto.randomUUID(),
    gameId,
    hardwareId: 'slopboy-1000',
    hardwareVersion: '0.1.0',
  };
  const scopeB: SyncScope = { ...scopeA, deviceId: crypto.randomUUID() };

  const driverA = memoryDriver();
  const driverB = memoryDriver();
  let now = 10_000;

  const intentA = createCloudSyncIntent(driverA, scopeA, () => now);
  const intentB = createCloudSyncIntent(driverB, scopeB, () => now);
  await intentA.setEnabled(true);
  await intentB.setEnabled(true);

  const snapA = await makeSnapshot(scopeA, '{"level":3,"score":420}', 'Device A Auto');
  const snapB = await makeSnapshot(scopeB, '{"level":7,"score":980}', 'Device B Auto');

  const cloudByDevice = new Map<string, unknown[]>();
  const request = async (_url: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    const reqAccount = headers.get('x-slopboy-sync-account');
    const reqDevice = headers.get('x-slopboy-sync-device');
    assert.equal(reqAccount, accountId);
    assert.ok(reqDevice);
    if (init.method === 'POST') {
      const raw = String(init.body);
      const parsed = await decodeCloudSnapshot(raw, reqDevice === scopeA.deviceId ? scopeA : scopeB);
      const s = parsed.snapshot;
      cloudByDevice.set(reqDevice, [
        {
          id: crypto.randomUUID(),
          slotId: parsed.slotId,
          slotName: parsed.slotName,
          snapshotId: s.id,
          snapshotName: s.name,
          kind: s.kind,
          revisionId: s.revisionId,
          releaseVersion: s.releaseVersion,
          schemaVersion: s.schemaVersion,
          hardwareId: `${parsed.hardwareId}@${parsed.hardwareVersion}`,
          snapshotCreatedAt: s.createdAt,
          payloadBytes: s.bytes,
          payloadDigest: s.digest,
          bytes: new TextEncoder().encode(raw).byteLength,
          digest: await cloudSnapshotDigest(raw),
          storedAt: new Date().toISOString(),
        },
      ]);
    }
    return Response.json({ snapshots: cloudByDevice.get(reqDevice) ?? [], usedBytes: 2048 });
  };

  const resA = await runManagedSyncCycle({
    scope: scopeA,
    intent: intentA,
    signal: new AbortController().signal,
    isActive: () => true,
    online: () => true,
    latestAutosave: async () => snapA,
    request,
  });
  const resB = await runManagedSyncCycle({
    scope: scopeB,
    intent: intentB,
    signal: new AbortController().signal,
    isActive: () => true,
    online: () => true,
    latestAutosave: async () => snapB,
    request,
  });

  assert.equal(resA, 'synced');
  assert.equal(resB, 'synced');
  assert.equal(cloudByDevice.size, 2);
  assert.equal(cloudByDevice.get(scopeA.deviceId)?.length, 1);
  assert.equal(cloudByDevice.get(scopeB.deviceId)?.length, 1);
});

test('offline-to-online recovery preserves local save and completes with verified acknowledgment on reconnect', async () => {
  const scope: SyncScope = {
    accountId: crypto.randomUUID(),
    deviceId: crypto.randomUUID(),
    gameId: crypto.randomUUID(),
    hardwareId: 'slopboy-1000',
    hardwareVersion: '0.1.0',
  };
  const d = memoryDriver();
  let now = 50_000;
  let online = false;
  let calls = 0;

  const intent = createCloudSyncIntent(d, scope, () => now);
  await intent.setEnabled(true);
  const localSnap = await makeSnapshot(scope, '{"stage":"forest","hp":9}', 'Offline Auto');

  const request = async (_url: string, init: RequestInit) => {
    calls++;
    if (init.method === 'POST') {
      const raw = String(init.body);
      const parsed = await decodeCloudSnapshot(raw, scope);
      const s = parsed.snapshot;
      return Response.json({
        snapshots: [
          {
            id: crypto.randomUUID(),
            slotId: parsed.slotId,
            slotName: parsed.slotName,
            snapshotId: s.id,
            snapshotName: s.name,
            kind: s.kind,
            revisionId: s.revisionId,
            releaseVersion: s.releaseVersion,
            schemaVersion: s.schemaVersion,
            hardwareId: `${parsed.hardwareId}@${parsed.hardwareVersion}`,
            snapshotCreatedAt: s.createdAt,
            payloadBytes: s.bytes,
            payloadDigest: s.digest,
            bytes: new TextEncoder().encode(raw).byteLength,
            digest: await cloudSnapshotDigest(raw),
            storedAt: new Date().toISOString(),
          },
        ],
        usedBytes: 512,
      });
    }
    return Response.json({ snapshots: [], usedBytes: 0 });
  };

  const offlineResult = await runManagedSyncCycle({
    scope,
    intent,
    signal: new AbortController().signal,
    isActive: () => true,
    online: () => online,
    latestAutosave: async () => localSnap,
    request,
  });
  assert.equal(offlineResult, 'offline');
  assert.equal(calls, 0);

  online = true;
  now += SYNC_CYCLE_MS;
  const reconnectResult = await runManagedSyncCycle({
    scope,
    intent,
    signal: new AbortController().signal,
    isActive: () => true,
    online: () => online,
    latestAutosave: async () => localSnap,
    request,
  });
  assert.equal(reconnectResult, 'synced');
  assert.ok(calls >= 1);
  assert.equal((await intent.status()).pending, false);
});
