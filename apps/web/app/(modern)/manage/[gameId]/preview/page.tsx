import {notFound, redirect} from 'next/navigation';
import {isGameUuid} from '@slopboy/catalog';
import PrivateKaplayPreview from '../../../../../components/ai/PrivateKaplayPreview';
import {V2ActionLink} from '../../../../../components/v2/V2RouteControls';
import {currentSubject} from '../../../../../lib/auth/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const metadata = {title: 'Private sandbox preview · Slopboy'};

export default async function PrivateGamePreviewPage({
  params,
  searchParams,
}: {
  params: Promise<{gameId: string}>;
  searchParams: Promise<{revision?: string | string[]}>;
}) {
  const actor = await currentSubject();
  if (!actor?.emailVerified) redirect('/dashboard');
  const {gameId} = await params;
  if (!isGameUuid(gameId)) notFound();
  const query = await searchParams;
  const revisionId =
    typeof query.revision === 'string' && isGameUuid(query.revision)
      ? query.revision
      : undefined;

  return (
    <main className="mx-auto max-w-5xl space-y-8 px-4 py-12 sm:px-6">
      <header className="space-y-4 border-b border-border pb-6">
        <p className="font-mono text-xs tracking-[0.14em] text-muted uppercase">
          Private draft · Isolated sandbox preview
        </p>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-2">
            <h1 className="text-3xl font-normal tracking-tight sm:text-4xl">
              Play private preview
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-muted">
              Runs your compiled draft inside an opaque-origin sandbox with strict CSP and watchdog
              protection. Public players cannot access this preview.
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
            <V2ActionLink
              href={`/manage/${encodeURIComponent(gameId)}/history`}
              variant="outline"
              size="sm"
            >
              Source history
            </V2ActionLink>
            <V2ActionLink href="/dashboard" variant="ghost" size="sm">
              Dashboard
            </V2ActionLink>
          </div>
        </div>
      </header>
      <PrivateKaplayPreview gameId={gameId} revisionId={revisionId} />
    </main>
  );
}
