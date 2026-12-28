import {currentSubject} from '@/lib/auth/server';
import {handleStagedArtifactRequest} from '@/server/staged-artifact-handler';
import {stagedArtifactStorage} from '@/server/staged-artifact-storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Context = {params: Promise<{gameId: string}>};

async function handle(request: Request, context: Context) {
  const connection = process.env.DATABASE_URL;
  const {gameId} = await context.params;
  return handleStagedArtifactRequest(request, gameId, {
    enabled: process.env.STAGED_ARTIFACTS_ENABLED === '1' && Boolean(connection),
    ticketSecret: process.env.STAGED_ARTIFACT_TICKET_SECRET,
    quotaBytes: Number(process.env.STAGED_ARTIFACT_QUOTA_BYTES ?? 16 * 1024 * 1024),
    getSubject: currentSubject,
    createStore: (actorId, id) => stagedArtifactStorage(connection ?? '', actorId, id),
  });
}

export {handle as GET, handle as POST, handle as PUT};
