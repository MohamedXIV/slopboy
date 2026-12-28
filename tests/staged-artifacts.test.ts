import {createHash, randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeStagedUploadDigest,
  parseUploadManifest,
  isProceduralProject,
  validateArtifactBytes,
  issueArtifactTicket,
  verifyArtifactTicket,
  type ProjectManifest,
  type Stage,
} from '../apps/web/server/staged-artifact-policy.ts';
import {
  handleStagedArtifactRequest,
  type StagedArtifactStore,
} from '../apps/web/server/staged-artifact-handler.ts';

const source = {path: 'src/game.ts', mime: 'text/typescript', bytes: 64, sha256: 'a'.repeat(64)};
const digest = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');

test('staging accepts a canonical entrypoint and rejects traversal, URLs and duplicate paths', () => {
  assert.ok(parseUploadManifest({files: [source]}));
  for (const path of [
    '../src/game.ts',
    'src/../game.ts',
    'https://example.invalid/x.ts',
    'http://169.254.169.254/latest/meta-data',
    'file:///etc/passwd',
    'data:text/javascript,alert(1)',
    'assets/x.svg',
    'src/%2e.ts',
    'index.html',
  ]) {
    assert.equal(parseUploadManifest({files: [source, {...source, path}]}), null);
  }
  assert.equal(parseUploadManifest({files: [source, source]}), null);
  assert.equal(parseUploadManifest({files: [{...source, bytes: 65537}]}), null);
});

test('tickets bind action, actor, game, stage, path, and expiration', () => {
  const secret = 'qa-only-secret'.repeat(4);
  const ticket = issueArtifactTicket(secret, 'read', 'actor', 'stage', 'src/game.ts', 100);
  assert.ok(verifyArtifactTicket(secret, ticket, 'read', 'actor', 'stage', 'src/game.ts', 99));
  assert.ok(!verifyArtifactTicket(secret, ticket, 'read', 'actor', 'stage', 'src/game.ts', 100));
  assert.ok(!verifyArtifactTicket(secret, ticket, 'read', 'other', 'stage', 'src/game.ts', 99));
  assert.ok(!verifyArtifactTicket(secret, ticket, 'upload', 'actor', 'stage', 'src/game.ts', 99));

  // Game-bound tickets reject cross-game replay
  const gameTicket = issueArtifactTicket(secret, 'read', 'actor', 'stage', 'src/game.ts', 100, 'game-a');
  assert.ok(verifyArtifactTicket(secret, gameTicket, 'read', 'actor', 'stage', 'src/game.ts', 99, 'game-a'));
  assert.ok(!verifyArtifactTicket(secret, gameTicket, 'read', 'actor', 'stage', 'src/game.ts', 99, 'game-b'));
  assert.ok(!verifyArtifactTicket(secret, gameTicket, 'read', 'actor', 'stage', 'src/game.ts', 99));
});

test('source can reference declared sibling modules only; asset bytes must match their declared digest and type', () => {
  const entry = Buffer.from("import {score} from './score.ts'; export default function setup() { return score; }");
  const helper = Buffer.from('export const score = 1;');
  const files = [entry, helper].map((bytes,index) => ({
    path: index === 0 ? 'src/game.ts' : 'src/score.ts', mime: 'text/typescript',
    bytes: bytes.length, sha256: digest(bytes),
  }));
  const manifest = parseUploadManifest({files})!;
  assert.ok(validateArtifactBytes(manifest,files[0],entry));
  assert.ok(validateArtifactBytes(manifest,files[1],helper));
  assert.ok(!validateArtifactBytes(parseUploadManifest({files:[files[0]]})!,files[0],entry));
  for (const specifier of ['https://example.invalid/x.ts', 'npm:example', '../assets/x.ts']) {
    const remote = Buffer.from(`export {x} from '${specifier}'; export default {};`);
    const file = {...files[0],bytes:remote.length,sha256:digest(remote)};
    assert.ok(!validateArtifactBytes(parseUploadManifest({files:[file]})!,file,remote));
  }
  const html = Buffer.from('<html>not an image</html>');
  const image = {path:'assets/x.png',mime:'image/png',bytes:html.length,sha256:digest(html)};
  assert.ok(!validateArtifactBytes(parseUploadManifest({files:[files[0],image]})!,image,html));
  assert.ok(!validateArtifactBytes(manifest,files[0],Buffer.from(entry.toString().replace('score','other'))));

  // Valid minimal PNG passes; truncated PNG without IEND trailer fails
  const validPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP1sAAAAASUVORK5CYII=', 'base64');
  const pngFile = {path: 'assets/sprite.png', mime: 'image/png', bytes: validPng.length, sha256: digest(validPng)};
  assert.ok(validateArtifactBytes(parseUploadManifest({files: [files[0], pngFile]})!, pngFile, validPng));
  const truncatedPng = validPng.subarray(0, validPng.length - 8);
  const badPngFile = {path: 'assets/sprite.png', mime: 'image/png', bytes: truncatedPng.length, sha256: digest(truncatedPng)};
  assert.ok(!validateArtifactBytes(parseUploadManifest({files: [files[0], badPngFile]})!, badPngFile, truncatedPng));
});

test('new staging is procedural while older manifests remain readable', () => {
  const legacy = parseUploadManifest({files:[source,{path:'assets/example.png',mime:'image/png',bytes:90,sha256:'b'.repeat(64)}]});
  assert.ok(legacy);
  assert.equal(isProceduralProject(legacy),false);
  assert.equal(isProceduralProject(parseUploadManifest({files:[source]})!),true);
});

test('computeStagedUploadDigest is deterministic regardless of input file order and sensitive to changes', () => {
  const fileA = {path: 'src/game.ts', mime: 'text/typescript', bytes: 64, sha256: 'a'.repeat(64)};
  const fileB = {path: 'src/helper.ts', mime: 'text/typescript', bytes: 32, sha256: 'b'.repeat(64)};
  const m1 = parseUploadManifest({files: [fileA, fileB]})!;
  const m2 = parseUploadManifest({files: [fileB, fileA]})!;
  const m3 = parseUploadManifest({files: [fileA, {...fileB, sha256: 'c'.repeat(64)}]})!;

  const d1 = computeStagedUploadDigest(m1);
  const d2 = computeStagedUploadDigest(m2);
  const d3 = computeStagedUploadDigest(m3);
  assert.match(d1, /^[0-9a-f]{64}$/);
  assert.equal(d1, d2);
  assert.notEqual(d1, d3);
});

function createMemoryStageBackend() {
  interface StoredProject {
    id: string;
    actorId: string;
    gameId: string;
    requestKey: string;
    manifest: ProjectManifest;
    capacity: number;
    expiresAtMs: number;
    finalizedAtMs: number | null;
    files: Map<string, {body: Buffer; sha256: string}>;
  }
  const games = new Map<string, {ownerId: string}>();
  const projects = new Map<string, StoredProject>();
  let nowMs = Date.parse('2026-12-28T12:00:00Z');

  const toStage = (p: StoredProject): Stage => ({
    id: p.id,
    expiresAt: new Date(p.expiresAtMs).toISOString(),
    finalizedAt: p.finalizedAtMs ? new Date(p.finalizedAtMs).toISOString() : null,
    manifest: p.manifest,
  });

  const storeFor = (actorId: string, gameId: string): StagedArtifactStore => {
    const owned = () => games.get(gameId)?.ownerId === actorId;
    return {
      async list() {
        if (!owned()) return {error: 'NOT_FOUND'};
        const items = [...projects.values()]
          .filter(p => p.actorId === actorId && p.gameId === gameId && (p.finalizedAtMs !== null || p.expiresAtMs > nowMs))
          .map(p => ({id: p.id, expiresAt: new Date(p.expiresAtMs).toISOString(), finalizedAt: p.finalizedAtMs ? new Date(p.finalizedAtMs).toISOString() : null}));
        return {projects: items};
      },
      async initiate(key, quota, manifest) {
        if (!owned()) return {error: 'NOT_FOUND'};
        // Reclaim expired unfinalized stages before checking quota
        for (const [id, p] of projects.entries()) {
          if (p.actorId === actorId && p.finalizedAtMs === null && p.expiresAtMs <= nowMs) {
            projects.delete(id);
          }
        }
        const existing = [...projects.values()].find(p => p.actorId === actorId && p.requestKey === key);
        if (existing) {
          if (existing.gameId !== gameId || JSON.stringify(existing.manifest) !== JSON.stringify(manifest)) {
            return {error: 'CONFLICT'};
          }
          return toStage(existing);
        }
        const capacity = manifest.files.reduce((sum, f) => sum + f.bytes, 0);
        const used = [...projects.values()].filter(p => p.actorId === actorId).reduce((sum, p) => sum + p.capacity, 0);
        if (used + capacity > quota) return {error: 'QUOTA'};
        const created: StoredProject = {
          id: randomUUID(),
          actorId,
          gameId,
          requestKey: key,
          manifest,
          capacity,
          expiresAtMs: nowMs + 30 * 60 * 1000,
          finalizedAtMs: null,
          files: new Map(),
        };
        projects.set(created.id, created);
        return toStage(created);
      },
      async describe(projectId) {
        if (!owned()) return {error: 'NOT_FOUND'};
        const p = projects.get(projectId);
        if (!p || p.actorId !== actorId || p.gameId !== gameId) return {error: 'NOT_FOUND'};
        if (p.finalizedAtMs === null && p.expiresAtMs <= nowMs) return {error: 'EXPIRED'};
        return toStage(p);
      },
      async upload(projectId, path, body) {
        if (!owned()) return {error: 'NOT_FOUND'};
        const p = projects.get(projectId);
        if (!p || p.actorId !== actorId || p.gameId !== gameId) return {error: 'NOT_FOUND'};
        if (p.finalizedAtMs !== null) return {error: 'FINALIZED'};
        if (p.expiresAtMs <= nowMs) return {error: 'EXPIRED'};
        const expected = p.manifest.files.find(f => f.path === path);
        if (!expected) return {error: 'NOT_FOUND'};
        const sha = digest(body);
        if (body.length !== expected.bytes || sha !== expected.sha256) return {error: 'DIGEST_MISMATCH'};
        if (!p.files.has(path)) p.files.set(path, {body: Buffer.from(body), sha256: sha});
        return {stored: true};
      },
      async finalize(projectId) {
        if (!owned()) return {error: 'NOT_FOUND'};
        const p = projects.get(projectId);
        if (!p || p.actorId !== actorId || p.gameId !== gameId) return {error: 'NOT_FOUND'};
        if (p.finalizedAtMs === null && p.expiresAtMs <= nowMs) return {error: 'EXPIRED'};
        if (p.finalizedAtMs === null) {
          for (const f of p.manifest.files) {
            const uploaded = p.files.get(f.path);
            if (!uploaded || uploaded.sha256 !== f.sha256) return {error: 'INCOMPLETE'};
          }
          p.finalizedAtMs = nowMs;
        }
        return toStage(p);
      },
      async read(projectId, path) {
        if (!owned()) return {error: 'NOT_FOUND'};
        const p = projects.get(projectId);
        if (!p || p.actorId !== actorId || p.gameId !== gameId || p.finalizedAtMs === null) return {error: 'NOT_FOUND'};
        const file = p.files.get(path);
        if (!file) return {error: 'NOT_FOUND'};
        return {body: file.body.toString('base64'), sha256: file.sha256};
      },
    };
  };

  return {
    registerGame: (gameId: string, ownerId: string) => games.set(gameId, {ownerId}),
    advanceSeconds: (secs: number) => { nowMs += secs * 1000; },
    nowSeconds: () => Math.floor(nowMs / 1000),
    storeFor,
  };
}

test('staged artifact HTTP handler enforces auth, origin, quota, idempotency, finalize lock, and signed cross-user isolation', async () => {
  const backend = createMemoryStageBackend();
  const alice = randomUUID();
  const bob = randomUUID();
  const gameId = randomUUID();
  const otherGameId = randomUUID();
  backend.registerGame(gameId, alice);
  backend.registerGame(otherGameId, alice);

  const secret = 'staged-artifact-test-secret-0123456789abcdef';
  const origin = 'https://slopboy.example';
  const entryCode = Buffer.from('export default function setup() { return { ok: true }; }');
  const entrySha = digest(entryCode);
  const manifestPayload = {
    files: [{path: 'src/game.ts', mime: 'text/typescript', bytes: entryCode.length, sha256: entrySha}],
  };

  const call = (req: Request, opts: {
    subject?: {id: string; emailVerified: boolean} | null;
    targetGameId?: string;
    enabled?: boolean;
    quotaBytes?: number;
  } = {}) => handleStagedArtifactRequest(req, opts.targetGameId ?? gameId, {
    enabled: opts.enabled ?? true,
    ticketSecret: secret,
    quotaBytes: opts.quotaBytes ?? entryCode.length,
    getSubject: async () => (opts.subject === undefined ? {id: alice, emailVerified: true} : opts.subject),
    createStore: backend.storeFor,
    nowSeconds: backend.nowSeconds,
  });

  // 1. Auth, verification, feature flag, and origin gates
  assert.equal((await call(new Request(`${origin}/api/manage/games/${gameId}/staged-artifacts`), {enabled: false})).status, 503);
  assert.equal((await call(new Request(`${origin}/api/manage/games/${gameId}/staged-artifacts`), {subject: null})).status, 401);
  assert.equal((await call(new Request(`${origin}/api/manage/games/${gameId}/staged-artifacts`), {subject: {id: alice, emailVerified: false}})).status, 403);
  assert.equal((await call(new Request(`${origin}/api/manage/games/${gameId}/staged-artifacts`, {
    method: 'POST',
    headers: {origin: 'https://evil.example', 'sec-fetch-site': 'cross-site', 'content-type': 'application/json'},
    body: '{}',
  }))).status, 403);

  // 2. Initiate stage + idempotent replay (must not double-charge quota) + conflict detection
  const submissionKey = randomUUID();
  const initReq = () => new Request(`${origin}/api/manage/games/${gameId}/staged-artifacts`, {
    method: 'POST',
    headers: {origin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json'},
    body: JSON.stringify({key: submissionKey, manifest: manifestPayload}),
  });
  const initRes = await call(initReq());
  assert.equal(initRes.status, 200);
  const stage = await initRes.json() as Stage & {revisionId: string | null; uploadDigest: string | null; tickets: Record<string, string>};
  assert.equal(stage.revisionId, null);
  assert.equal(stage.uploadDigest, null);
  assert.ok(stage.tickets['src/game.ts']);

  // Replay with exact key + manifest succeeds even when quota is now full
  const replayRes = await call(initReq());
  assert.equal(replayRes.status, 200);
  assert.equal((await replayRes.json() as Stage).id, stage.id);

  // Replay with a new key exceeds quota
  const quotaRes = await call(new Request(`${origin}/api/manage/games/${gameId}/staged-artifacts`, {
    method: 'POST',
    headers: {origin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json'},
    body: JSON.stringify({key: randomUUID(), manifest: manifestPayload}),
  }));
  assert.equal(quotaRes.status, 429);

  // Replay with same key but different game returns 409 CONFLICT
  const conflictRes = await call(initReq(), {targetGameId: otherGameId});
  assert.equal(conflictRes.status, 409);

  // 3. Upload validation: reject Content-Encoding, wrong MIME, oversized body, tampered bytes, wrong ticket
  const fileUrl = `${origin}/api/manage/games/${gameId}/staged-artifacts?project=${stage.id}&file=${encodeURIComponent('src/game.ts')}`;
  const uploadTicket = stage.tickets['src/game.ts'];

  assert.equal((await call(new Request(fileUrl, {
    method: 'PUT',
    headers: {origin, 'sec-fetch-site': 'same-origin', 'content-type': 'text/typescript', 'content-encoding': 'gzip', 'x-slopboy-artifact-ticket': uploadTicket},
    body: entryCode,
  }))).status, 415);

  assert.equal((await call(new Request(fileUrl, {
    method: 'PUT',
    headers: {origin, 'sec-fetch-site': 'same-origin', 'content-type': 'text/html', 'x-slopboy-artifact-ticket': uploadTicket},
    body: entryCode,
  }))).status, 415);

  assert.equal((await call(new Request(fileUrl, {
    method: 'PUT',
    headers: {origin, 'sec-fetch-site': 'same-origin', 'content-type': 'text/typescript', 'x-slopboy-artifact-ticket': uploadTicket},
    body: Buffer.concat([entryCode, Buffer.from('extra')]),
  }))).status, 413);

  assert.equal((await call(new Request(fileUrl, {
    method: 'PUT',
    headers: {origin, 'sec-fetch-site': 'same-origin', 'content-type': 'text/typescript', 'x-slopboy-artifact-ticket': uploadTicket},
    body: Buffer.from(entryCode.toString().replace('true', 'fals')),
  }))).status, 422);

  // Finalize before upload fails with 409 INCOMPLETE
  const incompleteRes = await call(new Request(`${origin}/api/manage/games/${gameId}/staged-artifacts?project=${stage.id}`, {
    method: 'POST',
    headers: {origin, 'sec-fetch-site': 'same-origin'},
  }));
  assert.equal(incompleteRes.status, 409);

  // Valid upload succeeds
  const uploadRes = await call(new Request(fileUrl, {
    method: 'PUT',
    headers: {origin, 'sec-fetch-site': 'same-origin', 'content-type': 'text/typescript', 'x-slopboy-artifact-ticket': uploadTicket},
    body: entryCode,
  }));
  assert.equal(uploadRes.status, 200);

  // 4. Finalize locks revision and records deterministic uploadDigest
  const finalizeRes = await call(new Request(`${origin}/api/manage/games/${gameId}/staged-artifacts?project=${stage.id}`, {
    method: 'POST',
    headers: {origin, 'sec-fetch-site': 'same-origin'},
  }));
  assert.equal(finalizeRes.status, 200);
  const finalized = await finalizeRes.json() as Stage & {revisionId: string; uploadDigest: string; tickets: Record<string, string>};
  assert.equal(finalized.revisionId, stage.id);
  assert.equal(finalized.uploadDigest, computeStagedUploadDigest(stage.manifest));

  // Uploading after finalize is rejected (upload ticket is rejected or stage is FINALIZED)
  const postFinalizeUpload = await call(new Request(fileUrl, {
    method: 'PUT',
    headers: {origin, 'sec-fetch-site': 'same-origin', 'content-type': 'text/typescript', 'x-slopboy-artifact-ticket': uploadTicket},
    body: entryCode,
  }));
  assert.equal(postFinalizeUpload.status, 409);

  // 5. Signed short-lived download: cross-user denied, wrong-game denied, expired denied, owner succeeds with sandboxed headers
  const readTicket = finalized.tickets['src/game.ts'];
  assert.equal((await call(new Request(fileUrl, {
    headers: {'x-slopboy-artifact-ticket': readTicket},
  }), {subject: {id: bob, emailVerified: true}})).status, 403);

  assert.equal((await call(new Request(fileUrl, {
    headers: {'x-slopboy-artifact-ticket': readTicket},
  }), {targetGameId: otherGameId})).status, 403);

  const downloadRes = await call(new Request(fileUrl, {
    headers: {'x-slopboy-artifact-ticket': readTicket},
  }));
  assert.equal(downloadRes.status, 200);
  assert.equal(downloadRes.headers.get('content-type'), 'application/octet-stream');
  assert.equal(downloadRes.headers.get('content-disposition'), 'attachment; filename="game.ts"');
  assert.equal(downloadRes.headers.get('content-security-policy'), "default-src 'none'; sandbox");
  assert.equal(downloadRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(downloadRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(await downloadRes.text(), entryCode.toString());

  // Advancing past 5-minute ticket expiry invalidates the signed read ticket
  backend.advanceSeconds(301);
  assert.equal((await call(new Request(fileUrl, {
    headers: {'x-slopboy-artifact-ticket': readTicket},
  }))).status, 403);

  // 6. Expired unfinalized upload reclaims quota automatically
  const abandonedRes = await call(new Request(`${origin}/api/manage/games/${gameId}/staged-artifacts`, {
    method: 'POST',
    headers: {origin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json'},
    body: JSON.stringify({key: randomUUID(), manifest: manifestPayload}),
  }), {quotaBytes: entryCode.length * 2});
  assert.equal(abandonedRes.status, 200);
  backend.advanceSeconds(31 * 60);
  const reclaimedRes = await call(new Request(`${origin}/api/manage/games/${gameId}/staged-artifacts`, {
    method: 'POST',
    headers: {origin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json'},
    body: JSON.stringify({key: randomUUID(), manifest: manifestPayload}),
  }), {quotaBytes: entryCode.length * 2});
  assert.equal(reclaimedRes.status, 200);
});
