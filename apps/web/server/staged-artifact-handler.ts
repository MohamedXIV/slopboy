import {UUID_PATTERN} from '@slopboy/cartridge';
import {sameOriginMutation} from '../lib/auth/auth-contract.ts';
import {readBoundedBytes, readBoundedJson} from './bounded-json.ts';
import {
  computeStagedUploadDigest,
  isProceduralProject,
  issueArtifactTicket,
  parseUploadManifest,
  validateArtifactBytes,
  verifyArtifactTicket,
  type ProjectManifest,
  type Stage,
} from './staged-artifact-policy.ts';

const privateArtifactHeaders = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
};

const response = (data: object, status = 200) =>
  Response.json(data, {status, headers: privateArtifactHeaders});
const failure = (error: string, status: number) => response({error}, status);

const errorStatus: Readonly<Record<string, number>> = {
  NOT_FOUND: 404,
  EXPIRED: 410,
  QUOTA: 429,
  INVALID_INPUT: 400,
  CONFLICT: 409,
  FINALIZED: 409,
  INCOMPLETE: 409,
  DIGEST_MISMATCH: 422,
};

export interface StagedArtifactStore {
  list: () => Promise<{projects: Omit<Stage, 'manifest'>[]} | {error: string}>;
  initiate: (key: string, quota: number, manifest: ProjectManifest) => Promise<Stage | {error: string}>;
  describe: (project: string) => Promise<Stage | {error: string}>;
  finalize: (project: string) => Promise<Stage | {error: string}>;
  upload: (project: string, path: string, body: Buffer) => Promise<{stored: boolean} | {error: string}>;
  read: (project: string, path: string) => Promise<{body: string; sha256: string} | {error: string}>;
}

export interface StagedArtifactHandlerDeps {
  readonly enabled: boolean;
  readonly ticketSecret: string | undefined;
  readonly quotaBytes: number;
  readonly getSubject: () => Promise<{id: string; emailVerified: boolean} | null>;
  readonly createStore: (actorId: string, gameId: string) => StagedArtifactStore;
  readonly nowSeconds?: () => number;
}

function present(stage: Stage, key: string, actor: string, gameId: string, now: number) {
  const expires = stage.finalizedAt
    ? now + 300
    : Math.min(now + 300, Math.floor(Date.parse(stage.expiresAt) / 1000));
  const action = stage.finalizedAt ? 'read' : 'upload';
  return response({
    ...stage,
    revisionId: stage.finalizedAt ? stage.id : null,
    uploadDigest: stage.finalizedAt ? computeStagedUploadDigest(stage.manifest) : null,
    ticketExpiresAt: expires,
    tickets: Object.fromEntries(stage.manifest.files.map(file =>
      [file.path, issueArtifactTicket(key, action, actor, stage.id, file.path, expires, gameId)])),
  });
}

export async function handleStagedArtifactRequest(
  request: Request,
  gameId: string,
  deps: StagedArtifactHandlerDeps,
): Promise<Response> {
  const key = deps.ticketSecret;
  if (!deps.enabled || !key || Buffer.byteLength(key) < 32) {
    return failure('UNAVAILABLE', 503);
  }
  if (request.method !== 'GET' && !sameOriginMutation(
    request.headers.get('origin'),
    request.url,
    request.headers.get('sec-fetch-site'),
    request.headers.get('host'),
  )) {
    return failure('INVALID_ORIGIN', 403);
  }
  const actor = await deps.getSubject();
  if (!actor) return failure('UNAUTHENTICATED', 401);
  if (!actor.emailVerified) return failure('FORBIDDEN', 403);
  if (!UUID_PATTERN.test(gameId)) return failure('NOT_FOUND', 404);

  const store = deps.createStore(actor.id, gameId);
  const url = new URL(request.url);
  const project = url.searchParams.get('project');
  const path = url.searchParams.get('file');
  const token = request.headers.get('x-slopboy-artifact-ticket');
  const now = deps.nowSeconds ? deps.nowSeconds() : Math.floor(Date.now() / 1000);

  try {
    if (request.method === 'GET' && project === null && path === null) {
      const list = await store.list();
      return 'error' in list ? failure(list.error, errorStatus[list.error] ?? 503) : response(list);
    }
    if (request.method === 'POST' && project === null && path === null) {
      if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
        return failure('UNSUPPORTED_MEDIA', 415);
      }
      let data: unknown;
      try { data = await readBoundedJson(request, 8192); }
      catch { return failure('INVALID_INPUT', 400); }
      if (!data || typeof data !== 'object' || Array.isArray(data) || Object.keys(data).length !== 2) {
        return failure('INVALID_INPUT', 400);
      }
      const {key: submission, manifest: raw} = data as Record<string, unknown>;
      const manifest = parseUploadManifest(raw);
      if (typeof submission !== 'string' || !UUID_PATTERN.test(submission) || !manifest) {
        return failure('INVALID_INPUT', 400);
      }
      if (!isProceduralProject(manifest)) return failure('PROCEDURAL_SOURCE_REQUIRED', 422);
      const quota = deps.quotaBytes;
      if (!Number.isSafeInteger(quota) || quota < 1 || quota > 64 * 1024 * 1024) {
        return failure('UNAVAILABLE', 503);
      }
      const stage = await store.initiate(submission, quota, manifest);
      return 'error' in stage ? failure(stage.error, errorStatus[stage.error] ?? 503) : present(stage, key, actor.id, gameId, now);
    }
    if (project === null || !UUID_PATTERN.test(project)) return failure('NOT_FOUND', 404);

    if (path === null && (request.method === 'GET' || request.method === 'POST')) {
      const stage = request.method === 'POST' ? await store.finalize(project) : await store.describe(project);
      return 'error' in stage ? failure(stage.error, errorStatus[stage.error] ?? 503) : present(stage, key, actor.id, gameId, now);
    }
    if (path === null || path.length > 64 || !verifyArtifactTicket(
      key,
      token,
      request.method === 'PUT' ? 'upload' : 'read',
      actor.id,
      project,
      path,
      now,
      gameId,
    )) {
      return failure('INVALID_TICKET', 403);
    }

    const stage = await store.describe(project);
    if ('error' in stage) return failure(stage.error, errorStatus[stage.error] ?? 503);
    const file = stage.manifest.files.find(item => item.path === path);
    if (!file) return failure('NOT_FOUND', 404);
    if (request.method === 'PUT') {
      if (stage.finalizedAt) return failure('FINALIZED', 409);
      if (request.headers.get('content-type') !== file.mime || request.headers.has('content-encoding')) {
        return failure('UNSUPPORTED_MEDIA', 415);
      }
      let body: Buffer;
      try { body = Buffer.from(await readBoundedBytes(request, file.bytes)); }
      catch { return failure('INVALID_SIZE', 413); }
      if (!validateArtifactBytes(stage.manifest, file, body)) return failure('INVALID_ARTIFACT', 422);
      const saved = await store.upload(project, path, body);
      return 'error' in saved ? failure(saved.error, errorStatus[saved.error] ?? 503) : response(saved);
    }
    if (request.method !== 'GET') return failure('INVALID_INPUT', 400);
    const artifact = await store.read(project, path);
    if ('error' in artifact) return failure(artifact.error, errorStatus[artifact.error] ?? 503);
    return new Response(Uint8Array.from(Buffer.from(artifact.body, 'base64')), {
      headers: {
        ...privateArtifactHeaders,
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${path.split('/').at(-1)}"`,
        'Content-Length': String(file.bytes),
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    });
  } catch {
    return failure('UNAVAILABLE', 503);
  }
}
