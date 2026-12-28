import {Alert, Card, Chip} from '@heroui/react';
import {notFound} from 'next/navigation';
import {isGameUuid} from '@slopboy/catalog';
import {currentSubject} from '../../../../lib/auth/server';
import {readPlayableGame} from '../../../../server/playable-catalog';
import {readVisibleCatalogGame, catalogDatabaseConfigured} from '../../../../server/catalog-data';
import {V2ActionLink} from '../../../../components/v2/V2RouteControls';
import GameCommunityPanel from '../../../../components/games/GameCommunityPanel';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const metadata = {title: 'Game details · Slopboy', robots: {index: false, follow: false}};

/** Metadata only. No arbitrary build or draft is executed on this route. */
export default async function GameDetails({params}: {params: Promise<{gameId: string}>}) {
  const {gameId} = await params;
  if (!isGameUuid(gameId)) notFound();

  if (!catalogDatabaseConfigured()) {
    return (
      <main className="mx-auto w-full max-w-3xl px-4 py-12">
        <Card>
          <Card.Header className="p-6 pb-2">
            <Card.Title className="text-2xl font-normal">Catalog unavailable</Card.Title>
            <Card.Description>Database-backed game details are not configured here.</Card.Description>
          </Card.Header>
          <Card.Footer className="p-6 pt-3">
            <V2ActionLink href="/library" variant="secondary" size="sm">
              Back to cartridges
            </V2ActionLink>
          </Card.Footer>
        </Card>
      </main>
    );
  }

  const session = await currentSubject();
  let game;
  try {
    game = await readVisibleCatalogGame(gameId, session?.emailVerified ? session.id : null);
  } catch {
    return (
      <main className="mx-auto w-full max-w-3xl px-4 py-12">
        <Card>
          <Card.Header className="p-6 pb-2">
            <Card.Title className="text-2xl font-normal">Catalog unavailable</Card.Title>
            <Card.Description>Please try again in a moment.</Card.Description>
          </Card.Header>
          <Card.Footer className="p-6 pt-3">
            <V2ActionLink href="/library" variant="secondary" size="sm">
              Back to cartridges
            </V2ActionLink>
          </Card.Footer>
        </Card>
      </main>
    );
  }
  if (!game) notFound();

  const playable = await readPlayableGame(gameId).catch(() => null);
  const encodedId = encodeURIComponent(game.id);

  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-10 sm:py-12 flex flex-col gap-6">
      <nav
        className="flex flex-wrap items-center justify-between gap-3 border-b border-separator pb-4"
        aria-label="Game page navigation"
      >
        <div className="flex flex-wrap items-center gap-2">
          <V2ActionLink href="/library" variant="secondary" size="sm">
            ← Library
          </V2ActionLink>
          {session?.emailVerified && (
            <V2ActionLink href="/dashboard" variant="ghost" size="sm">
              My Games
            </V2ActionLink>
          )}
        </div>

        {game.isOwner && (
          <div className="flex flex-wrap items-center gap-2">
            <V2ActionLink href={`/manage/${encodedId}`} variant="secondary" size="sm">
              Manage game
            </V2ActionLink>
            <V2ActionLink href={`/manage/${encodedId}/preview`} variant="outline" size="sm">
              Creator preview
            </V2ActionLink>
          </div>
        )}
      </nav>

      <Card>
        <Card.Header className="p-6 pb-5 border-b border-separator flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <Chip variant="secondary">{game.genre}</Chip>
            <Chip variant="secondary">{game.status.replace('_', ' ')}</Chip>
            <Chip variant="soft" color={game.visibility === 'public' ? 'success' : 'accent'}>
              {game.visibility}
            </Chip>
            {game.ownerKind === 'platform' && (
              <Chip variant="soft" color="accent">
                Slopboy-owned
              </Chip>
            )}
            {game.isOwner && (
              <Chip variant="soft" color="accent">
                Your game
              </Chip>
            )}
            {!game.isOwner && game.accessGrant && (
              <Chip variant="soft" color="accent">
                {`Shared · ${game.accessGrant}`}
              </Chip>
            )}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1.5">
              <Card.Title className="text-3xl sm:text-4xl font-normal tracking-tight">
                {game.title}
              </Card.Title>
              <Card.Description className="text-base">
                {game.tagline ?? 'Slopboy handheld cartridge'}
              </Card.Description>
            </div>

            {playable && (
              <V2ActionLink href={`/play/${playable.gameId}`} variant="primary" size="md">
                Play now ↗
              </V2ActionLink>
            )}
          </div>
        </Card.Header>

        <Card.Content className="p-6 flex flex-col gap-5">
          <p className="text-[15px] leading-relaxed whitespace-pre-line">
            {game.description ?? 'No description provided yet.'}
          </p>

          {!playable && (
            <Alert status="default">
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Description>
                  This cartridge is not published to the public player yet.
                  {game.isOwner ? ' Open Creator preview from Manage to test your validated draft.' : ''}
                </Alert.Description>
              </Alert.Content>
            </Alert>
          )}

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-[var(--radius)] border border-border bg-[var(--surface-secondary)] p-4 text-xs">
            <div>
              <dt className="font-mono uppercase tracking-[0.08em] text-muted">
                {game.isOwner ? 'Latest revision' : 'Published revision'}
              </dt>
              <dd className="mt-1 font-mono break-all">
                {game.revisionId
                  ? `${game.revisionId}${game.revisionStatus ? ` · ${game.revisionStatus}` : ''}`
                  : 'No built revision yet'}
              </dd>
            </div>
            <div>
              <dt className="font-mono uppercase tracking-[0.08em] text-muted">Isolation</dt>
              <dd className="mt-1 text-muted">
                Metadata-only view. No unreviewed cartridge code runs on this page.
              </dd>
            </div>
          </dl>
        </Card.Content>
      </Card>

      <GameCommunityPanel
        gameId={game.id}
        isOwner={game.isOwner}
        signedIn={Boolean(session?.emailVerified)}
      />
    </main>
  );
}
