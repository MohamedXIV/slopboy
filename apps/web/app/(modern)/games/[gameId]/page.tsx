import {Alert, Card, Chip} from '@heroui/react';
import {notFound} from 'next/navigation';
import {isGameUuid} from '@slopboy/catalog';
import {currentSubject} from '../../../../lib/auth/server';
import {readPlayableGame} from '../../../../server/playable-catalog';
import {readVisibleCatalogGame, catalogDatabaseConfigured} from '../../../../server/catalog-data';
import {V2ActionLink} from '../../../../components/v2/V2RouteControls';
import V2CartridgeArt from '../../../../components/v2/V2CartridgeArt';
import {
  CartridgeIcon,
  GamepadIcon,
  makeCartridgeEmblem,
  PlayIcon,
  ShieldCheckIcon,
  SlidersIcon,
} from '../../../../components/auth/DashboardIcons';
import '../../../../components/auth/dashboard-studio.css';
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
  const emblem = makeCartridgeEmblem(game.title);

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:py-10 flex flex-col gap-7">
      <nav
        className="flex flex-wrap items-center justify-between gap-3"
        aria-label="Game page navigation"
      >
        <div className="flex flex-wrap items-center gap-2">
          <V2ActionLink href="/library" variant="secondary" size="sm">
            <span className="inline-flex items-center gap-1.5">
              <GamepadIcon /> ← Library
            </span>
          </V2ActionLink>
          {session?.emailVerified && (
            <V2ActionLink href="/dashboard" variant="ghost" size="sm">
              <span className="inline-flex items-center gap-1.5">
                <CartridgeIcon /> My Studio
              </span>
            </V2ActionLink>
          )}
        </div>

        {game.isOwner && (
          <div className="flex flex-wrap items-center gap-2">
            <V2ActionLink href={`/manage/${encodedId}`} variant="secondary" size="sm">
              <span className="inline-flex items-center gap-1.5">
                <SlidersIcon /> Manage game
              </span>
            </V2ActionLink>
            <V2ActionLink href={`/manage/${encodedId}/preview`} variant="outline" size="sm">
              <span className="inline-flex items-center gap-1.5">
                <PlayIcon /> Creator preview
              </span>
            </V2ActionLink>
          </div>
        )}
      </nav>

      {/* Tactile Cartridge Showcase Hero */}
      <section className="sb-studio-hero overflow-hidden">
        <div className="grid grid-cols-1 md:grid-cols-12">
          <div className="md:col-span-5 sb-cartridge-stage sb-studio-dotgrid border-b md:border-b-0 md:border-r border-separator p-6 sm:p-8">
            <V2CartridgeArt id={game.id} title={game.title} emblem={emblem} index={0} />
          </div>

          <div className="md:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-5">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <Chip variant="secondary" size="sm">
                  {game.genre}
                </Chip>
                <Chip variant="soft" size="sm" color={game.visibility === 'public' ? 'success' : 'accent'}>
                  {game.visibility}
                </Chip>
                <Chip variant="secondary" size="sm">
                  {game.status.replace('_', ' ')}
                </Chip>
                {game.ownerKind === 'platform' && (
                  <Chip variant="soft" size="sm" color="accent">
                    Slopboy-owned
                  </Chip>
                )}
                {game.isOwner && (
                  <Chip variant="soft" size="sm" color="accent">
                    Your cartridge
                  </Chip>
                )}
                {!game.isOwner && game.accessGrant && (
                  <Chip variant="soft" size="sm" color="accent">
                    {`Shared · ${game.accessGrant}`}
                  </Chip>
                )}
              </div>

              <div className="space-y-1.5">
                <h1 className="text-3xl sm:text-4xl font-medium tracking-tight">{game.title}</h1>
                <p className="text-base text-muted">{game.tagline ?? 'Slopboy handheld cartridge'}</p>
              </div>

              <p className="text-sm sm:text-[15px] leading-relaxed whitespace-pre-line pt-1">
                {game.description ?? 'No description provided yet.'}
              </p>
            </div>

            <div className="flex flex-col gap-4 pt-4 border-t border-separator">
              <div className="flex flex-wrap items-center gap-2.5">
                {playable ? (
                  <V2ActionLink href={`/play/${playable.gameId}`} variant="primary" size="md">
                    <span className="inline-flex items-center gap-2">
                      <PlayIcon /> Play cartridge
                    </span>
                  </V2ActionLink>
                ) : game.isOwner ? (
                  <V2ActionLink href={`/manage/${encodedId}/preview`} variant="primary" size="md">
                    <span className="inline-flex items-center gap-2">
                      <PlayIcon /> Boot private preview
                    </span>
                  </V2ActionLink>
                ) : null}

                {game.isOwner && (
                  <V2ActionLink href={`/manage/${encodedId}`} variant="secondary" size="md">
                    <span className="inline-flex items-center gap-1.5">
                      <SlidersIcon /> Edit &amp; share
                    </span>
                  </V2ActionLink>
                )}
              </div>

              {!playable && (
                <Alert status="default">
                  <Alert.Indicator />
                  <Alert.Content>
                    <Alert.Description>
                      This cartridge is not published to the public player yet.
                      {game.isOwner ? ' Use Boot private preview to test your validated draft.' : ''}
                    </Alert.Description>
                  </Alert.Content>
                </Alert>
              )}

              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-[var(--radius)] border border-border bg-[var(--surface-secondary)] p-3.5 text-xs">
                <div>
                  <dt className="font-mono uppercase tracking-[0.08em] text-muted">
                    {game.isOwner ? 'Latest revision' : 'Published revision'}
                  </dt>
                  <dd className="mt-1 font-mono break-all">
                    {game.revisionId
                      ? `${game.revisionId.slice(0, 12)}…${game.revisionStatus ? ` · ${game.revisionStatus}` : ''}`
                      : 'No built revision yet'}
                  </dd>
                </div>
                <div>
                  <dt className="font-mono uppercase tracking-[0.08em] text-muted flex items-center gap-1">
                    <ShieldCheckIcon className="text-[var(--success)]" /> Isolation
                  </dt>
                  <dd className="mt-1 text-muted">
                    Metadata-only view. No unreviewed code executes here.
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </div>
      </section>

      <GameCommunityPanel
        gameId={game.id}
        isOwner={game.isOwner}
        signedIn={Boolean(session?.emailVerified)}
      />
    </main>
  );
}
