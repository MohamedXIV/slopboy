import {NextResponse} from 'next/server';
import {isGameUuid} from '@slopboy/catalog';
import type {inspectPrivateSource} from '@slopboy/cartridge';
import {PRIVATE_SOURCE_TEMPLATE} from '@slopboy/cartridge/private-source-template';
import {PrivateSourceBuildProviderError,runPrivateSourceBuild} from './private-source-build';
import {currentSubject} from '../lib/auth/server';
import {sameOriginMutation} from '../lib/auth/auth-contract';
import {readBoundedJson} from './bounded-json';
import {parseGameMetadata} from './game-management-contract';
import {saveValidatedPrivateSource} from './private-source-save';
import {executePrivateSourceSave} from './private-source-db';

type InspectedPrivateSource = Extract<ReturnType<typeof inspectPrivateSource>, {ok: true}>;

export const privateHeaders = {'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff'};
const response = (data: object, status = 200) => NextResponse.json(data, {status, headers: privateHeaders});

export async function submitPrivateSource(request: Request, gameId: string | null) {
  if (!sameOriginMutation(request.headers.get('origin'), request.url, request.headers.get('sec-fetch-site'), request.headers.get('host')))
    return response({error: 'INVALID_ORIGIN'}, 403);
  const actor = await currentSubject();
  if (!actor) return response({error: 'UNAUTHENTICATED'}, 401);
  if (!actor.emailVerified) return response({error: 'FORBIDDEN'}, 403);
  if (gameId !== null && !isGameUuid(gameId)) return response({error: 'NOT_FOUND'}, 404);
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
    return response({error: 'EXPECTED_JSON'}, 415);

  let body: unknown;
  try { body = await readBoundedJson(request, 400_000); }
  catch { return response({error: 'INVALID_INPUT'}, 400); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return response({error: 'INVALID_INPUT'}, 400);
  const input = body as Record<string, unknown>;
  if (Object.keys(input).some(key => !['intent','content','metadata','submission'].includes(key)) ||
      (input.intent !== 'validate' && input.intent !== 'save') || (gameId !== null && input.metadata !== undefined))
    return response({error: 'INVALID_INPUT'}, 400);
  const metadata = gameId === null ? parseGameMetadata(input.metadata) : null;
  if (gameId === null && !metadata) return response({error: 'INVALID_METADATA'}, 400);
  const submission = input.submission;
  if (input.intent === 'save' && (typeof submission !== 'string' || !isGameUuid(submission)))
    return response({error: 'INVALID_SUBMISSION'}, 400);

  const submitted = input.content as {
    readonly engine: string;
    readonly version: string;
    readonly language: 'typescript' | 'javascript';
    readonly source: string;
  };
  let built;
  try {
    built = await runPrivateSourceBuild(submitted);
  } catch (error) {
    if (error instanceof PrivateSourceBuildProviderError) {
      const errorCode = error.code === 'BUSY'
        ? 'BUILD_PROVIDER_BUSY'
        : error.code === 'INVALID_INPUT'
          ? 'INVALID_INPUT'
          : 'BUILD_PROVIDER_UNAVAILABLE';
      return response({
        error: errorCode,
        ...(error.retryAfterSeconds ? {retryAfterSeconds: error.retryAfterSeconds} : {}),
      }, error.status);
    }
    return response({error: 'BUILD_PROVIDER_UNAVAILABLE'}, 503);
  }
  if (built.status !== 'ready') {
    const status = built.code === 'TIMEOUT' ? 504 : built.code === 'CRASH' ? 500 : 422;
    return response({error: 'REJECTED_BY_VALIDATION', code: built.code, diagnostics: built.diagnostics}, status);
  }

  // The remote worker has validated and transpiled this exact source. Rebuild the
  // persisted manifest from its verified bundle so the legacy fingerprint shape stays stable.
  const content: InspectedPrivateSource = {
    ok: true,
    source: submitted.source,
    language: submitted.language,
    manifest: {
      schemaVersion: 1,
      engine: {
        id: PRIVATE_SOURCE_TEMPLATE.id,
        version: PRIVATE_SOURCE_TEMPLATE.version,
        adapterProtocol: PRIVATE_SOURCE_TEMPLATE.adapterProtocol,
      },
      deviceProfile: PRIVATE_SOURCE_TEMPLATE.deviceProfile,
      entrypoint: built.bundle.entrypoint,
      assets: [],
    },
  };

  if (input.intent === 'validate')
    return response({status: 'validated', bundleDigest: built.bundle.bundleDigest});
  const saved = await saveValidatedPrivateSource({
    actor, gameId, submission: submission as string, metadata, content,
  }, executePrivateSourceSave);
  return response(saved.data, saved.status);
}
