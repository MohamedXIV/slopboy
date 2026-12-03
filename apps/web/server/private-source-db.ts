import {neon} from '@neondatabase/serverless';
import type {ExecuteSourceSave} from './private-source-save';

/** The existing invoker-rights transaction enforces ownership, quota and replay. */
export const executePrivateSourceSave: ExecuteSourceSave = async command => {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('Private storage unavailable');
  const db = neon(url);
  const [saved] = await db`SELECT * FROM public.save_validated_source(
    ${command.actorId}::uuid, ${command.platformId}::uuid, ${command.gameId}::uuid,
    ${command.newGameId}::uuid, ${command.revisionId}::uuid, ${command.submission}::uuid, ${command.fingerprint},
    ${JSON.stringify(command.metadata)}::jsonb, ${JSON.stringify(command.manifest)}::jsonb,
    ${command.language}, ${command.source})`;
  return saved;
};
