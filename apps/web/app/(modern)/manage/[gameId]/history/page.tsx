import {notFound, redirect} from 'next/navigation';
import {isGameUuid} from '@slopboy/catalog';
import SourceHistory from '../../../../../components/ai/SourceHistory';
import {V2ActionLink} from '../../../../../components/v2/V2RouteControls';
import {currentSubject} from '../../../../../lib/auth/server';

export const dynamic = 'force-dynamic';
export const metadata = {title: 'Private source history · Slopboy'};

export default async function GameSourceHistory({params}: {params: Promise<{gameId: string}>}) {
  const actor = await currentSubject();
  if (!actor?.emailVerified) redirect('/dashboard');
  const {gameId} = await params;
  if (!isGameUuid(gameId)) notFound();
  return (
    <main className="mx-auto max-w-4xl space-y-8 px-4 py-12 sm:px-6">
      <header className="space-y-4 border-b border-border pb-6">
        <p className="font-mono text-xs tracking-[0.14em] text-muted uppercase">
          Private game · Version history
        </p>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-2">
            <h1 className="text-3xl font-normal tracking-tight sm:text-4xl">
              Source version history
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-muted">
              View earlier revisions, compare line changes, load one into the editor, and explicitly
              save it as a new revision. Older revisions remain unchanged.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <V2ActionLink
              href={`/manage/${encodeURIComponent(gameId)}`}
              variant="secondary"
              size="sm"
            >
              Manage game
            </V2ActionLink>
            <V2ActionLink href="/dashboard" variant="ghost" size="sm">
              Back to My Games
            </V2ActionLink>
          </div>
        </div>
      </header>
      <SourceHistory gameId={gameId} />
    </main>
  );
}
