import {createHash, randomUUID} from 'node:crypto';
import {isGameUuid} from '../../../packages/catalog/src/index.ts';
import type {inspectPrivateSource} from '../../../packages/cartridge/src/private-source.ts';
import type {GameMetadata} from './game-management-contract.ts';
import {PLATFORM_OWNER_ID} from './game-ownership.ts';

type InspectedSource = Extract<ReturnType<typeof inspectPrivateSource>, {ok: true}>;
// Legacy dashboard manifests retain their exact serialization and fingerprint.
// MCP drafts carry a verified canonical revision, not a caller-defined revision.
type SavedManifest = InspectedSource['manifest'] & {readonly deviceRevision?: string};
type ValidatedSource = InspectedSource & {manifest: SavedManifest};

export interface PrivateSourceSave {
  // Trusted transport adapters derive this actor from verified authentication.
  readonly actor: {readonly id: string; readonly emailVerified: boolean};
  readonly gameId: string | null;
  readonly submission: string;
  readonly metadata: GameMetadata | null;
  readonly content: ValidatedSource;
}

export interface SourceSaveCommand {
  readonly actorId: string;
  readonly platformId: string;
  readonly gameId: string | null;
  readonly newGameId: string;
  readonly revisionId: string;
  readonly submission: string;
  readonly fingerprint: string;
  readonly metadata: GameMetadata | null;
  readonly manifest: ValidatedSource['manifest'];
  readonly language: ValidatedSource['language'];
  readonly source: string;
}

export type ExecuteSourceSave = (command: SourceSaveCommand) => Promise<unknown>;

const unavailable = () => ({data: {error: 'PRIVATE_STORAGE_UNAVAILABLE'}, status: 503});

/** Shared durable-save boundary for verified transports. No cookie, MCP or HTTP dependencies. */
export async function saveValidatedPrivateSource(input: PrivateSourceSave, execute: ExecuteSourceSave) {
  const {actor, gameId, metadata, submission, content} = input;
  if (!actor.emailVerified || !isGameUuid(actor.id) || actor.id === PLATFORM_OWNER_ID)
    return {data: {error: 'FORBIDDEN'}, status: 403};
  if (gameId !== null && !isGameUuid(gameId))
    return {data: {error: 'NOT_FOUND'}, status: 404};
  if (!isGameUuid(submission))
    return {data: {error: 'INVALID_SUBMISSION'}, status: 400};
  if ((gameId === null) !== (metadata !== null))
    return {data: {error: 'INVALID_METADATA'}, status: 400};

  // Preserve the existing dashboard fingerprint format so old retries remain valid.
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([gameId, metadata, content.manifest, content.language, content.source])).digest('hex');
  const command: SourceSaveCommand = {
    actorId: actor.id, platformId: PLATFORM_OWNER_ID, gameId,
    newGameId: randomUUID(), revisionId: randomUUID(), submission, fingerprint,
    metadata, manifest: content.manifest, language: content.language, source: content.source,
  };
  try {
    const raw = await execute(command);
    if (!raw || typeof raw !== 'object') return unavailable();
    const saved = raw as Record<string, unknown>;
    switch (saved.outcome) {
      case 'stored':
      case 'replayed': {
        const {game_id, revision_id, checksum} = saved;
        if (typeof game_id !== 'string' || !isGameUuid(game_id) ||
            typeof revision_id !== 'string' || !isGameUuid(revision_id) ||
            typeof checksum !== 'string' || !/^[0-9a-f]{64}$/.test(checksum) ||
            (gameId !== null && game_id !== gameId) ||
            (saved.outcome === 'stored' &&
              (game_id !== (gameId ?? command.newGameId) || revision_id !== command.revisionId)))
          return unavailable();
        const expectedChecksum = createHash('sha256').update(content.source, 'utf8').digest('hex');
        if (checksum !== expectedChecksum) return unavailable();
        return {data: {gameId: game_id, revisionId: revision_id, checksum,
          status: 'stored_validated'}, status: saved.outcome === 'stored' ? 201 : 200};
      }
      case 'quota': return {data: {error: 'SOURCE_QUOTA'}, status: 429};
      case 'conflict': return {data: {error: 'SUBMISSION_CONFLICT'}, status: 409};
      case 'forbidden': return {data: {error: 'FORBIDDEN'}, status: 403};
      case 'not_found': return {data: {error: 'NOT_FOUND'}, status: 404};
      default: return unavailable();
    }
  } catch { /* Never expose provider errors or private source. */ }
  return unavailable();
}
