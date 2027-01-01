'use client';

import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useRouter} from 'next/navigation';
import {Alert, Button, Card, Chip, Input, Spinner, TextField} from '@heroui/react';
import {V2ActionLink, V2TextLink} from '../v2/V2RouteControls';
import V2CartridgeArt from '../v2/V2CartridgeArt';
import SignOutButton from './SignOutButton';
import ActivateProfileButton from './ActivateProfileButton';
import {
  AlertTriangleIcon,
  CartridgeIcon,
  CodeBracketIcon,
  FolderIcon,
  GamepadIcon,
  HistoryIcon,
  makeCartridgeEmblem,
  PlayIcon,
  PlusIcon,
  RefreshIcon,
  ShieldCheckIcon,
  SlidersIcon,
  SparklesIcon,
  UsersIcon,
} from './DashboardIcons';
import './dashboard-studio.css';
import type {DelegationDashboard} from '../../server/mcp-delegation-contract';
import {
  deriveGameBuildOutcome,
  filterDashboardGames,
  formatIntegrationClientLabel,
  formatRelativeOrDate,
  summarizeDashboardMetrics,
  type DashboardFilter,
  type DashboardGame,
  type IntegrationSnapshot,
} from '../../lib/dashboard-status';

type User = {id: string; email: string; displayName: string; emailVerified: boolean};
type Profile = {id: string; displayName: string; role: 'player' | 'creator' | 'admin' | 'system'};
type SharedGame = {
  id: string;
  title: string;
  genre: string;
  status: string;
  visibility: string;
  ownerName: string;
  grantType: string;
  expiresAt: string | null;
};
type Account = {user: User; profile: Profile | null};

const FILTER_OPTIONS: readonly {id: DashboardFilter; label: string}[] = [
  {id: 'all', label: 'All'},
  {id: 'draft', label: 'Drafts'},
  {id: 'review_pending', label: 'In review'},
  {id: 'published', label: 'Published'},
  {id: 'attention', label: 'Needs attention'},
];

export default function AccountDashboard({
  trustedPreviewEnabled,
  stagedArtifactsEnabled = false,
}: {
  trustedPreviewEnabled: boolean;
  stagedArtifactsEnabled?: boolean;
}) {
  const router = useRouter();
  const [account, setAccount] = useState<Account | null>(null);
  const [games, setGames] = useState<readonly DashboardGame[]>([]);
  const [sharedGames, setSharedGames] = useState<readonly SharedGame[]>([]);
  const [delegation, setDelegation] = useState<DelegationDashboard | null>(null);
  const [integrationState, setIntegrationState] = useState<IntegrationSnapshot['state']>('loading');
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [refreshing, setRefreshing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<DashboardFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const generation = useRef(0);

  const refresh = useCallback(
    async (isManual = false) => {
      const current = ++generation.current;
      if (isManual) setRefreshing(true);
      else setStatus('loading');
      setError('');

      try {
        const me = await fetch('/api/account/me', {credentials: 'same-origin', cache: 'no-store'});
        if (current !== generation.current) return;
        if (me.status === 401) {
          router.replace('/auth/sign-in');
          return;
        }
        if (me.status === 503) {
          const problem = (await me.json().catch(() => null)) as {error?: string} | null;
          if (current !== generation.current) return;
          if (problem?.error === 'AUTH_NOT_CONFIGURED') {
            router.replace('/auth/sign-in');
            return;
          }
        }
        if (!me.ok) {
          setStatus('unavailable');
          setRefreshing(false);
          return;
        }
        const data = (await me.json()) as Account;
        if (current !== generation.current) return;
        if (!data?.user || typeof data.user.id !== 'string') {
          setStatus('unavailable');
          setRefreshing(false);
          return;
        }
        setAccount(data);

        if (data.profile && data.user.emailVerified) {
          const [gamesRes, sharedRes, appsRes] = await Promise.all([
            fetch('/api/account/games', {credentials: 'same-origin', cache: 'no-store'}),
            fetch('/api/account/shared-games', {credentials: 'same-origin', cache: 'no-store'}).catch(() => null),
            fetch('/api/account/connected-apps', {credentials: 'same-origin', cache: 'no-store'}).catch(() => null),
          ]);
          if (current !== generation.current) return;

          if (!gamesRes.ok) {
            setError('Private game library is temporarily unavailable.');
            setGames([]);
          } else {
            const catalog = (await gamesRes.json()) as {games: DashboardGame[]};
            if (current !== generation.current) return;
            setGames(Array.isArray(catalog.games) ? catalog.games : []);
          }

          if (sharedRes && sharedRes.ok) {
            const shared = (await sharedRes.json()) as {games: SharedGame[]};
            if (current === generation.current) {
              setSharedGames(Array.isArray(shared.games) ? shared.games : []);
            }
          } else if (current === generation.current) {
            setSharedGames([]);
          }

          if (!appsRes) {
            setDelegation(null);
            setIntegrationState('unavailable');
          } else if (appsRes.status === 404) {
            setDelegation(null);
            setIntegrationState('disabled');
          } else if (appsRes.ok) {
            const nextApps = (await appsRes.json()) as DelegationDashboard;
            if (
              current === generation.current &&
              Array.isArray(nextApps.pending) &&
              Array.isArray(nextApps.grants)
            ) {
              setDelegation(nextApps);
              setIntegrationState('ready');
            } else if (current === generation.current) {
              setDelegation(null);
              setIntegrationState('unavailable');
            }
          } else {
            setDelegation(null);
            setIntegrationState('unavailable');
          }
        } else {
          setGames([]);
          setSharedGames([]);
          setDelegation(null);
          setIntegrationState('disabled');
        }

        if (current === generation.current) {
          setLastSyncedAt(new Date().toISOString());
          setStatus('ready');
          setRefreshing(false);
        }
      } catch {
        if (current === generation.current) {
          setStatus('unavailable');
          setRefreshing(false);
        }
      }
    },
    [router],
  );

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void refresh(false);
    });
    const ref = generation;
    return () => {
      active = false;
      ref.current++;
    };
  }, [refresh]);

  const integrationSnapshot = useMemo<IntegrationSnapshot>(
    () => ({
      state: integrationState,
      pendingCount: delegation?.pending.length ?? 0,
      activeCount: delegation?.grants.length ?? 0,
    }),
    [delegation, integrationState],
  );

  const metrics = useMemo(
    () => summarizeDashboardMetrics(games, integrationSnapshot),
    [games, integrationSnapshot],
  );

  const visibleGames = useMemo(
    () => filterDashboardGames(games, filter, searchQuery),
    [games, filter, searchQuery],
  );

  if (status === 'loading') {
    return (
      <main className="mx-auto w-full max-w-6xl px-4 py-12">
        <Card>
          <Card.Content className="flex flex-row items-center gap-3 p-6">
            <Spinner size="sm" />
            <p role="status" className="text-sm text-muted">
              Booting your Slopboy studio…
            </p>
          </Card.Content>
        </Card>
      </main>
    );
  }

  if (status === 'unavailable' || !account) {
    return (
      <main className="mx-auto w-full max-w-4xl px-4 py-12">
        <Card>
          <Card.Header className="p-6 pb-2">
            <Card.Title className="text-2xl font-normal">Account service unavailable</Card.Title>
            <Card.Description>Sign-in or private storage could not be verified right now.</Card.Description>
          </Card.Header>
          <Card.Content className="p-6 pt-3">
            <Alert status="warning">
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Title>Guest saves stay local</Alert.Title>
                <Alert.Description>Your local saves are safe on this device.</Alert.Description>
              </Alert.Content>
            </Alert>
          </Card.Content>
          <Card.Footer className="p-6 pt-0 flex flex-wrap gap-2">
            <Button size="sm" variant="primary" onPress={() => void refresh(false)}>
              Try again
            </Button>
            <V2ActionLink href="/library" variant="secondary" size="sm">
              Open guest library ↗
            </V2ActionLink>
          </Card.Footer>
        </Card>
      </main>
    );
  }

  const {user, profile} = account;
  const readyAccount = Boolean(user.emailVerified && profile);

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:py-10 flex flex-col gap-7">
      {/* Studio Hero Banner */}
      <header className="sb-studio-hero p-6 sm:p-7 flex flex-col gap-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-accent">
                <CartridgeIcon className="shrink-0" />
                Slopboy Studio
              </span>
              {profile && (
                <Chip color="accent" variant="soft" size="sm">
                  {profile.role}
                </Chip>
              )}
              {lastSyncedAt && (
                <span className="font-mono text-[11px] text-muted">
                  · Synced {formatRelativeOrDate(lastSyncedAt)}
                </span>
              )}
            </div>

            <h1 className="text-2xl sm:text-4xl font-medium tracking-tight">
              Welcome back, {user.displayName}
            </h1>
            <p className="text-sm text-muted max-w-xl">
              Your private cartridge shelf, sandbox previews, and creator tools in one place.{' '}
              <span className="font-mono text-xs opacity-75">({user.email})</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {readyAccount && (
              <>
                <V2ActionLink href="/manage/new" variant="primary" size="sm">
                  <span className="inline-flex items-center gap-1.5">
                    <PlusIcon /> New cartridge
                  </span>
                </V2ActionLink>
                <V2ActionLink href="/ai" variant="secondary" size="sm">
                  <span className="inline-flex items-center gap-1.5">
                    <SparklesIcon /> Build with AI
                  </span>
                </V2ActionLink>
                <Button
                  size="sm"
                  variant="outline"
                  isPending={refreshing}
                  onPress={() => void refresh(true)}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <RefreshIcon /> Refresh
                  </span>
                </Button>
                {profile?.role === 'admin' && (
                  <V2ActionLink href="/admin" variant="outline" size="sm">
                    Admin console
                  </V2ActionLink>
                )}
              </>
            )}
            <SignOutButton />
          </div>
        </div>

        {/* Compact Interactive Studio Pills */}
        {readyAccount && (
          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-separator">
            <button
              type="button"
              data-active={filter === 'all'}
              onClick={() => setFilter('all')}
              className="sb-studio-stat-pill"
            >
              <CartridgeIcon className="text-accent" />
              <strong className="tabular-nums">{metrics.totalGames}</strong>
              <span className="text-muted">
                {metrics.totalGames === 1 ? 'Cartridge' : 'Cartridges'}
              </span>
            </button>

            <button
              type="button"
              data-active={filter === 'published'}
              onClick={() => setFilter('published')}
              className="sb-studio-stat-pill"
            >
              <ShieldCheckIcon className="text-[var(--success)]" />
              <strong className="tabular-nums text-[var(--success)]">{metrics.readyOrLiveCount}</strong>
              <span className="text-muted">Ready to play</span>
            </button>

            <button
              type="button"
              data-active={filter === 'attention'}
              onClick={() => setFilter('attention')}
              className="sb-studio-stat-pill"
            >
              <AlertTriangleIcon className={metrics.attentionCount > 0 ? 'text-[var(--danger)]' : 'text-muted'} />
              <strong className={`tabular-nums ${metrics.attentionCount > 0 ? 'text-[var(--danger)]' : ''}`}>
                {metrics.attentionCount}
              </strong>
              <span className="text-muted">
                {metrics.attentionCount > 0 ? 'Needs fix' : 'Blocked'}
              </span>
            </button>

            {sharedGames.length > 0 && (
              <span className="sb-studio-stat-pill">
                <UsersIcon className="text-accent" />
                <strong className="tabular-nums">{sharedGames.length}</strong>
                <span className="text-muted">Shared with you</span>
              </span>
            )}

            {integrationState === 'ready' && (
              <V2TextLink href="/dashboard/connected-apps" className="sb-studio-stat-pill no-underline">
                <SparklesIcon className="text-accent" />
                <strong className="tabular-nums">{metrics.activeAppGrants}</strong>
                <span className="text-muted">Connected AI apps</span>
              </V2TextLink>
            )}
          </div>
        )}
      </header>

      {/* Verification / Profile Onboarding */}
      {!user.emailVerified && (
        <Alert status="warning">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>Verify your email to unlock creator tools</Alert.Title>
            <Alert.Description>
              Check your inbox for the verification link before creating private drafts or connecting AI tools.
            </Alert.Description>
          </Alert.Content>
        </Alert>
      )}

      {user.emailVerified && !profile && (
        <Card>
          <Card.Header className="p-6 pb-2">
            <Card.Title className="text-xl font-normal">Finish setting up your creator profile</Card.Title>
            <Card.Description>
              Activate your private account storage. Local guest saves are never uploaded automatically.
            </Card.Description>
          </Card.Header>
          <Card.Content className="p-6 pt-3">
            <ActivateProfileButton onActivated={() => void refresh(false)} />
          </Card.Content>
        </Card>
      )}

      {readyAccount && (
        <>
          {/* Pending AI Delegation Alert */}
          {integrationState === 'ready' && delegation && delegation.pending.length > 0 && (
            <Alert status="warning">
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Title>
                  {delegation.pending.length} AI assistant{' '}
                  {delegation.pending.length === 1 ? 'request needs' : 'requests need'} your approval
                </Alert.Title>
                <Alert.Description>
                  Review pending private-draft permissions before an external assistant can save drafts to your account.
                  <span className="ml-2">
                    <V2TextLink href="/dashboard/connected-apps" className="font-medium underline">
                      Review requests →
                    </V2TextLink>
                  </span>
                </Alert.Description>
              </Alert.Content>
            </Alert>
          )}

          {/* Cartridge Shelf Section */}
          <section aria-label="My cartridges" className="flex flex-col gap-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end justify-between">
              <div>
                <h2 className="text-xl sm:text-2xl font-medium tracking-tight flex items-center gap-2">
                  <span>My Cartridge Shelf</span>
                  <Chip variant="secondary" size="sm">
                    {games.length}
                  </Chip>
                </h2>
                <p className="text-sm text-muted">
                  Boot a private sandbox preview, manage builds, or inspect saved versions.
                </p>
              </div>

              {games.length > 0 && (
                <div className="w-full sm:w-64">
                  <TextField aria-label="Search my games">
                    <Input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search by title or engine…"
                    />
                  </TextField>
                </div>
              )}
            </div>

            {games.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter my games">
                {FILTER_OPTIONS.map((item) => (
                  <Button
                    key={item.id}
                    size="sm"
                    variant={filter === item.id ? 'primary' : 'secondary'}
                    onPress={() => setFilter(item.id)}
                  >
                    {item.label}
                    {item.id === 'attention' && metrics.attentionCount > 0
                      ? ` (${metrics.attentionCount})`
                      : ''}
                  </Button>
                ))}
              </div>
            )}

            {error && (
              <Alert status="danger">
                <Alert.Indicator />
                <Alert.Content>
                  <Alert.Title>Library unavailable</Alert.Title>
                  <Alert.Description>{error}</Alert.Description>
                </Alert.Content>
              </Alert>
            )}

            {games.length === 0 ? (
              <div className="sb-new-cartridge-slot sb-studio-dotgrid">
                <span className="sb-step-icon-badge">
                  <CartridgeIcon />
                </span>
                <div className="space-y-1 max-w-md">
                  <h3 className="text-lg font-medium">Your cartridge shelf is empty</h3>
                  <p className="text-sm text-muted">
                    Generate a tiny handheld game with ChatGPT, Claude, or Gemini, or paste your own code to boot your first cartridge.
                  </p>
                </div>
                <div className="flex flex-wrap justify-center gap-2 pt-1">
                  <V2ActionLink href="/ai" variant="primary" size="sm">
                    <span className="inline-flex items-center gap-1.5">
                      <SparklesIcon /> Build with AI
                    </span>
                  </V2ActionLink>
                  <V2ActionLink href="/manage/new" variant="secondary" size="sm">
                    <span className="inline-flex items-center gap-1.5">
                      <CodeBracketIcon /> Paste code
                    </span>
                  </V2ActionLink>
                </div>
              </div>
            ) : visibleGames.length === 0 ? (
              <div className="rounded-[var(--radius)] border border-border bg-[var(--surface-secondary)] p-8 text-center flex flex-col items-center gap-3">
                <p className="text-sm text-muted">No cartridges match the current filter or search.</p>
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => {
                    setFilter('all');
                    setSearchQuery('');
                  }}
                >
                  Clear filters
                </Button>
              </div>
            ) : (
              <ul className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {visibleGames.map((game, index) => {
                  const outcome = deriveGameBuildOutcome(game);
                  const showPreviewLink =
                    outcome.canPreviewDraft ||
                    (trustedPreviewEnabled && game.visibility === 'private' && game.status === 'draft');
                  const isDraftNeedingFix = outcome.needsAttention;
                  const emblem = makeCartridgeEmblem(game.title);

                  return (
                    <li key={game.id} className="sb-cartridge-card">
                      {/* Visual Procedural Cartridge Showcase */}
                      <div className="sb-cartridge-stage sb-studio-dotgrid">
                        <V2CartridgeArt id={game.id} title={game.title} emblem={emblem} index={index} />
                      </div>

                      {/* Card Body */}
                      <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
                        <div className="space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <V2TextLink
                              href={`/games/${game.id}`}
                              className="font-semibold text-lg leading-snug truncate"
                            >
                              {game.title}
                            </V2TextLink>
                            <Chip
                              variant="soft"
                              size="sm"
                              color={game.visibility === 'public' ? 'success' : 'accent'}
                            >
                              {game.visibility}
                            </Chip>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <Chip variant="soft" size="sm" color={outcome.tone}>
                              {outcome.label}
                            </Chip>
                            <Chip variant="secondary" size="sm">
                              {game.status.replace('_', ' ')}
                            </Chip>
                            {game.latestRevision && (
                              <Chip variant="secondary" size="sm">
                                {game.latestRevision.engineId} · {game.latestRevision.engineVersion}
                              </Chip>
                            )}
                            {game.latestRevision?.deviceProfile && (
                              <Chip variant="secondary" size="sm">
                                {game.latestRevision.deviceProfile}
                              </Chip>
                            )}
                          </div>

                          <p className="text-xs text-muted flex flex-wrap items-center gap-x-2 gap-y-1">
                            {game.sourceDraft && (
                              <span>
                                Saved{' '}
                                <time dateTime={game.sourceDraft.savedAt}>
                                  {formatRelativeOrDate(game.sourceDraft.savedAt)}
                                </time>
                              </span>
                            )}
                            {game.latestRevision ? (
                              <span className="font-mono">
                                · Rev {game.latestRevision.revisionNumber}
                                {game.latestRevision.releaseVersion
                                  ? ` (${game.latestRevision.releaseVersion})`
                                  : ''}
                              </span>
                            ) : (
                              <span className="font-mono">· Unreleased draft</span>
                            )}
                          </p>

                          {outcome.needsAttention ? (
                            <Alert status="danger">
                              <Alert.Indicator />
                              <Alert.Content>
                                <Alert.Title>{outcome.label}</Alert.Title>
                                <Alert.Description>{outcome.detail}</Alert.Description>
                              </Alert.Content>
                            </Alert>
                          ) : (
                            <p className="text-xs text-muted leading-relaxed">{outcome.detail}</p>
                          )}
                        </div>

                        {/* Action Bar */}
                        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-separator">
                          {showPreviewLink ? (
                            <V2ActionLink href={`/manage/${game.id}/preview`} variant="primary" size="sm">
                              <span className="inline-flex items-center gap-1.5">
                                <PlayIcon /> Play preview
                              </span>
                            </V2ActionLink>
                          ) : game.visibility === 'private' ? (
                            <Button
                              size="sm"
                              variant="outline"
                              isDisabled
                              aria-label={outcome.previewDisabledReason ?? 'Preview unavailable'}
                            >
                              Preview locked
                            </Button>
                          ) : (
                            <V2ActionLink href={`/play/${game.id}`} variant="primary" size="sm">
                              <span className="inline-flex items-center gap-1.5">
                                <PlayIcon /> Play live
                              </span>
                            </V2ActionLink>
                          )}

                          <V2ActionLink
                            href={`/manage/${game.id}`}
                            variant={isDraftNeedingFix ? 'primary' : 'secondary'}
                            size="sm"
                          >
                            <span className="inline-flex items-center gap-1.5">
                              <SlidersIcon /> {isDraftNeedingFix ? 'Fix & manage' : 'Manage'}
                            </span>
                          </V2ActionLink>

                          {game.sourceDraft && (
                            <V2ActionLink href={`/manage/${game.id}/history`} variant="outline" size="sm">
                              <span className="inline-flex items-center gap-1.5">
                                <HistoryIcon /> History
                              </span>
                            </V2ActionLink>
                          )}

                          {stagedArtifactsEnabled && game.visibility === 'private' && (
                            <V2ActionLink href={`/manage/${game.id}/artifacts`} variant="ghost" size="sm">
                              <span className="inline-flex items-center gap-1.5">
                                <FolderIcon /> Files
                              </span>
                            </V2ActionLink>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}

                {/* Tactile "Insert New Cartridge" Slot when viewing All */}
                {filter === 'all' && !searchQuery.trim() && (
                  <li className="sb-new-cartridge-slot sb-studio-dotgrid">
                    <span className="sb-step-icon-badge">
                      <PlusIcon />
                    </span>
                    <div className="space-y-1 max-w-xs">
                      <h3 className="text-base font-medium">Create another cartridge</h3>
                      <p className="text-xs text-muted leading-relaxed">
                        Start from an AI-generated prompt or drop your TypeScript cartridge directly into the sandbox.
                      </p>
                    </div>
                    <div className="flex flex-wrap justify-center gap-2 pt-1">
                      <V2ActionLink href="/ai" variant="secondary" size="sm">
                        <span className="inline-flex items-center gap-1.5">
                          <SparklesIcon /> Build with AI
                        </span>
                      </V2ActionLink>
                      <V2ActionLink href="/manage/new" variant="outline" size="sm">
                        <span className="inline-flex items-center gap-1.5">
                          <CodeBracketIcon /> Paste code
                        </span>
                      </V2ActionLink>
                    </div>
                  </li>
                )}
              </ul>
            )}
          </section>

          {/* Creator Workshop / Connected AI Apps */}
          {integrationState === 'ready' && delegation ? (
            <Card>
              <Card.Header className="p-6 pb-3 border-b border-separator flex flex-row flex-wrap items-center justify-between gap-3">
                <div>
                  <Card.Title className="text-xl font-medium flex items-center gap-2">
                    <SparklesIcon className="text-accent" />
                    <span>Connected AI Assistants</span>
                  </Card.Title>
                  <Card.Description>
                    Live delegated MCP write permissions for ChatGPT, Claude, and Gemini.
                  </Card.Description>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <V2ActionLink href="/dashboard/connected-apps" variant="secondary" size="sm">
                    Manage permissions
                  </V2ActionLink>
                  <V2ActionLink href="/ai" variant="outline" size="sm">
                    AI Game Guide ↗
                  </V2ActionLink>
                </div>
              </Card.Header>
              <Card.Content className="p-6 flex flex-col gap-4">
                {delegation.grants.length === 0 && delegation.pending.length === 0 ? (
                  <p className="text-sm text-muted">
                    No external AI assistants currently have write permission for your account. Connect ChatGPT,
                    Claude, or Gemini via MCP and approve the request here when prompted.
                  </p>
                ) : (
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {delegation.grants.map((grant) => (
                      <li
                        key={grant.id}
                        className="rounded-[var(--radius)] border border-border bg-[var(--surface-secondary)] p-4 flex flex-col gap-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-sm">
                            {formatIntegrationClientLabel(grant.clientId, grant.issuer)}
                          </span>
                          <Chip variant="soft" color="success" size="sm">
                            Active · Private drafts
                          </Chip>
                        </div>
                        <p className="font-mono text-xs text-muted truncate" title={grant.clientId}>
                          Client: {grant.clientId}
                        </p>
                        <p className="text-xs text-muted">
                          Expires {new Date(grant.expiresAt).toLocaleDateString()}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </Card.Content>
            </Card>
          ) : (
            <Card>
              <Card.Header className="p-6 pb-3 border-b border-separator flex flex-row flex-wrap items-center justify-between gap-3">
                <div>
                  <Card.Title className="text-xl font-medium flex items-center gap-2">
                    <SparklesIcon className="text-accent" />
                    <span>Creator Workshop · How to ship a tiny game</span>
                  </Card.Title>
                  <Card.Description>
                    Three quick steps from a game idea to a playable handheld cartridge.
                  </Card.Description>
                </div>
                <V2ActionLink href="/ai" variant="outline" size="sm">
                  Open AI Game Guide ↗
                </V2ActionLink>
              </Card.Header>
              <Card.Content className="p-6 flex flex-col gap-4">
                {integrationState === 'unavailable' && (
                  <Alert status="warning">
                    <Alert.Indicator />
                    <Alert.Content>
                      <Alert.Description>
                        Could not verify connected app permissions right now. Refresh to check again.
                      </Alert.Description>
                    </Alert.Content>
                  </Alert>
                )}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="sb-workshop-step">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="sb-step-icon-badge">
                          <SparklesIcon />
                        </span>
                        <span className="font-mono text-[11px] font-semibold text-muted">STEP 01</span>
                      </div>
                      <h3 className="font-medium text-sm">Generate with AI</h3>
                      <p className="text-xs text-muted leading-relaxed">
                        Copy the versioned Slopboy prompt into ChatGPT, Claude, or Gemini to build a clean cartridge module.
                      </p>
                    </div>
                    <div>
                      <V2TextLink href="/ai" className="text-xs font-medium">
                        Launch AI Builder →
                      </V2TextLink>
                    </div>
                  </div>

                  <div className="sb-workshop-step">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="sb-step-icon-badge">
                          <CodeBracketIcon />
                        </span>
                        <span className="font-mono text-[11px] font-semibold text-muted">STEP 02</span>
                      </div>
                      <h3 className="font-medium text-sm">Paste &amp; Validate</h3>
                      <p className="text-xs text-muted leading-relaxed">
                        Drop your code into the private validator to check syntax, secrets, and sandbox rules automatically.
                      </p>
                    </div>
                    <div>
                      <V2TextLink href="/manage/new" className="text-xs font-medium">
                        Paste cartridge code →
                      </V2TextLink>
                    </div>
                  </div>

                  <div className="sb-workshop-step">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="sb-step-icon-badge">
                          <GamepadIcon />
                        </span>
                        <span className="font-mono text-[11px] font-semibold text-muted">STEP 03</span>
                      </div>
                      <h3 className="font-medium text-sm">Play &amp; Share</h3>
                      <p className="text-xs text-muted leading-relaxed">
                        Boot your game on the handheld preview, test offline saves, and share private links with friends.
                      </p>
                    </div>
                    <div>
                      <V2TextLink href="/library" className="text-xs font-medium">
                        Explore playable library →
                      </V2TextLink>
                    </div>
                  </div>
                </div>

                {integrationState === 'disabled' && (
                  <p className="text-xs text-muted">
                    Direct MCP write delegation is currently turned off in this environment — paste-code drafts and AI Guide prompts work at full speed.
                  </p>
                )}
              </Card.Content>
            </Card>
          )}

          {/* Shared With Me */}
          {sharedGames.length > 0 ? (
            <section aria-label="Shared with me" className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-medium flex items-center gap-2">
                  <UsersIcon className="text-accent" />
                  <span>Shared with me</span>
                  <Chip variant="secondary" size="sm">
                    {sharedGames.length}
                  </Chip>
                </h2>
              </div>
              <ul className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {sharedGames.map((item, idx) => (
                  <li
                    key={item.id}
                    className="rounded-[var(--radius)] border border-border bg-[var(--surface)] p-4 flex items-center gap-4 transition-colors hover:border-[var(--accent)]"
                  >
                    <V2CartridgeArt
                      id={item.id}
                      title={item.title}
                      emblem={makeCartridgeEmblem(item.title)}
                      index={idx}
                      compact
                    />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <V2TextLink href={`/games/${item.id}`} className="font-semibold text-base truncate">
                          {item.title}
                        </V2TextLink>
                        <Chip variant="secondary" size="sm">
                          {item.genre}
                        </Chip>
                        <Chip variant="soft" color="accent" size="sm">
                          {item.grantType}
                        </Chip>
                      </div>
                      <p className="font-mono text-xs text-muted">
                        By {item.ownerName}
                        {item.expiresAt
                          ? ` · Expires ${new Date(item.expiresAt).toLocaleDateString()}`
                          : ''}
                      </p>
                      <div className="pt-1">
                        <V2ActionLink href={`/games/${item.id}`} variant="secondary" size="sm">
                          <span className="inline-flex items-center gap-1.5">
                            <PlayIcon /> Open game
                          </span>
                        </V2ActionLink>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : (
            <div className="rounded-[var(--radius)] border border-border bg-[var(--surface)] px-5 py-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-sm text-muted">
                <UsersIcon className="text-accent shrink-0" />
                <span>
                  <strong className="text-[var(--foreground)] font-medium">Shared with me:</strong> No private friend cartridges yet.
                </span>
              </div>
              <Chip variant="secondary" size="sm">
                0 shared
              </Chip>
            </div>
          )}
        </>
      )}

      <footer className="flex flex-wrap items-center justify-between gap-3 pt-4 text-xs text-muted border-t border-separator">
        <span>Local guest saves and offline cartridges are never silently imported or deleted.</span>
        <V2ActionLink href="/library" variant="secondary" size="sm">
          <span className="inline-flex items-center gap-1.5">
            <GamepadIcon /> Continue playing ↗
          </span>
        </V2ActionLink>
      </footer>
    </main>
  );
}
