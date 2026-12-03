import {inspectPrivateSource, PRIVATE_SOURCE_TEMPLATE} from '../../../packages/cartridge/src/private-source.ts';
import {getV2HardwareProfile, V2_DEVICE_1000} from '../../../packages/hardware/src/v2.ts';
import type {DraftSaveRequest, DraftSaveReceipt} from '../../../packages/mcp/src/index.ts';
import {parseGameMetadata} from './game-management-contract.ts';
import {saveValidatedPrivateSource, type ExecuteSourceSave} from './private-source-save.ts';

/** Must resolve a verified OAuth subject to a current Slopboy account using trusted server data.
 * No client-provided emailVerified claim or owner ID may be passed as identity. */
export type ResolveVerifiedCreator = (subjectId: string) =>
  Promise<{readonly id: string; readonly emailVerified: boolean} | null>;

/** Not installed on any HTTP route until the production OAuth acceptance gate passes. */
export function createMcpDraftWriter(resolveCreator: ResolveVerifiedCreator, execute: ExecuteSourceSave) {
  return async (draft: DraftSaveRequest): Promise<DraftSaveReceipt> => {
    try {
      const actor = await resolveCreator(draft.ownerId);
      if (!actor || actor.id !== draft.ownerId || !actor.emailVerified) return {ok: false, error: 'FORBIDDEN'};
      const profile = getV2HardwareProfile(draft.deviceProfile);
      if (!profile || profile.id !== PRIVATE_SOURCE_TEMPLATE.deviceProfile ||
          profile.revision !== draft.deviceRevision || profile.revision !== V2_DEVICE_1000.revision ||
          draft.engineId !== PRIVATE_SOURCE_TEMPLATE.id || draft.engineVersion !== PRIVATE_SOURCE_TEMPLATE.version)
        return {ok: false, error: 'VALIDATION_FAILED'};
      // Match the dashboard's canonical metadata and source validator.
      const metadata = parseGameMetadata({title: draft.title, genre: 'Other'});
      if (!metadata) return {ok: false, error: 'INVALID_METADATA'};
      const content = inspectPrivateSource({
        engine: draft.engineId, version: draft.engineVersion,
        language: draft.language, source: draft.sourceCode,
      });
      if (!content.ok) return {ok: false, error: 'VALIDATION_FAILED'};
      const saved = await saveValidatedPrivateSource({
        actor, gameId: null, metadata, submission: draft.submissionId,
        content: {...content, manifest: {...content.manifest, deviceRevision: profile.revision}},
      }, execute);
      if ((saved.status === 201 || saved.status === 200) &&
          'gameId' in saved.data && typeof saved.data.gameId === 'string' &&
          typeof saved.data.revisionId === 'string' && typeof saved.data.checksum === 'string') {
        return {ok: true, gameId: saved.data.gameId, revisionId: saved.data.revisionId, checksum: saved.data.checksum};
      }
      const errors = ['SOURCE_QUOTA', 'SUBMISSION_CONFLICT', 'FORBIDDEN', 'PRIVATE_STORAGE_UNAVAILABLE',
        'INVALID_METADATA', 'INVALID_SUBMISSION', 'VALIDATION_FAILED', 'NOT_FOUND'] as const;
      const failureCode = 'error' in saved.data ? saved.data.error : undefined;
      const error = errors.find(code => code === failureCode);
      return {ok: false, error: error ?? 'PRIVATE_STORAGE_UNAVAILABLE'};
    } catch {
      return {ok: false, error: 'PRIVATE_STORAGE_UNAVAILABLE'};
    }
  };
}
