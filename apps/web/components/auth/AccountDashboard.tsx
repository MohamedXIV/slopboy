'use client';

import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useRouter} from 'next/navigation';
import {Alert, Button, Card, Chip, Input, Spinner, TextField} from '@heroui/react';
import {V2ActionLink, V2TextLink} from '../v2/V2RouteControls';
import SignOutButton from './SignOutButton';
import ActivateProfileButton from './ActivateProfileButton';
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
      <main className="mx-auto w-full max-w-5xl px-4 py-12">
        <Card>
          <Card.Content className="flex flex-row items-center gap-3 p-6">
            <Spinner size="sm" />
            <p role="status" className="text-sm text-muted">
              Loading your private workspace…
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
    <main className="mx-auto w-full max-w-5xl px-4 py-10 sm:py-12 flex flex-col gap-6">
      {/* Header */}
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between border-b border-separator pb-6">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-accent">
              Slopboy · Creator Workspace
            </p>
            {profile && (
              <Chip color="accent" variant="soft">
                {profile.role}
              </Chip>
            )}
          </div>
          <h1 className="text-3xl sm:text-4xl font-normal tracking-tight">
            Welcome back, {user.displayName}
          </h1>
          <p className="text-sm text-muted">
            {user.email}
            {lastSyncedAt && (
              <span className="ml-2 font-mono text-xs opacity-80">
                · Updated {formatRelativeOrDate(lastSyncedAt)}
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {readyAccount && (
            <>
              <V2ActionLink href="/manage/new" variant="primary" size="sm">
                + New game (Paste code)
              </V2ActionLink>
              <Button
                size="sm"
                variant="secondary"
                isPending={refreshing}
                onPress={() => void refresh(true)}
              >
                Refresh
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
          {/* Summary Strip */}
          <section aria-label="Workspace overview" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className="text-left rounded-[var(--radius)] border border-border bg-[var(--surface)] p-4 transition-colors hover:border-[var(--accent)] focus-visible:outline-2 focus-visible:outline-[var(--focus)]"
            >
              <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted">My games</p>
              <p className="mt-1.5 text-2xl font-semibold tabular-nums">{metrics.totalGames}</p>
              <p className="mt-1 text-xs text-muted">Private drafts &amp; published titles</p>
            </button>

            <button
              type="button"
              onClick={() => setFilter('published')}
              className="text-left rounded-[var(--radius)] border border-border bg-[var(--surface)] p-4 transition-colors hover:border-[var(--accent)] focus-visible:outline-2 focus-visible:outline-[var(--focus)]"
            >
              <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted">Validated / live</p>
              <p className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--success)]">
                {metrics.readyOrLiveCount}
              </p>
              <p className="mt-1 text-xs text-muted">
                {metrics.inReviewCount > 0 ? `${metrics.inReviewCount} in moderation review` : 'Ready to preview or play'}
              </p>
            </button>

            <button
              type="button"
              onClick={() => setFilter('attention')}
              className="text-left rounded-[var(--radius)] border border-border bg-[var(--surface)] p-4 transition-colors hover:border-[var(--accent)] focus-visible:outline-2 focus-visible:outline-[var(--focus)]"
            >
              <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted">Needs attention</p>
              <p
                className={`mt-1.5 text-2xl font-semibold tabular-nums ${
                  metrics.attentionCount > 0 ? 'text-[var(--danger)]' : ''
                }`}
              >
                {metrics.attentionCount}
              </p>
              <p className="mt-1 text-xs text-muted">
                {metrics.attentionCount > 0 ? 'Validation or build issues' : 'No blocked drafts'}
              </p>
            </button>

            <div className="rounded-[var(--radius)] border border-border bg-[var(--surface)] p-4">
              <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted">AI connections</p>
              <p className="mt-1.5 text-2xl font-semibold tabular-nums">
                {integrationState === 'ready' ? metrics.activeAppGrants : '—'}
              </p>
              <p className="mt-1 text-xs text-muted">
                {integrationState === 'ready'
                  ? metrics.pendingAppRequests > 0
                    ? `${metrics.pendingAppRequests} pending approval`
                    : 'Active draft permissions'
                  : integrationState === 'disabled'
                    ? 'Delegation off in this env'
                    : 'Status unavailable'}
              </p>
            </div>
          </section>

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

          {/* My Games Card */}
          <Card>
            <Card.Header className="p-6 pb-4 border-b border-separator flex flex-col gap-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <Card.Title className="text-xl font-normal">My Games</Card.Title>
                  <Card.Description>
                    Private drafts created via Paste Code or connected AI assistants, plus your published releases.
                  </Card.Description>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <V2ActionLink href="/ai" variant="outline" size="sm">
                    Build with AI ↗
                  </V2ActionLink>
                  <V2ActionLink href="/manage/new" variant="primary" size="sm">
                    Paste code
                  </V2ActionLink>
                </div>
              </div>

              {games.length > 0 && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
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
                  <div className="w-full sm:w-64">
                    <TextField aria-label="Search my games">
                      <Input
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search by title or engine…"
                      />
                    </TextField>
                  </div>
                </div>
              )}
            </Card.Header>

            <Card.Content className="p-6 flex flex-col gap-4">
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
                <div className="rounded-[var(--radius)] border border-dashed border-border bg-[var(--surface-secondary)] p-8 text-center flex flex-col items-center gap-3">
                  <h2 className="text-lg font-medium">No games in your workspace yet</h2>
                  <p className="max-w-md text-sm text-muted">
                    Start by pasting a cartridge draft directly, or generate one in ChatGPT, Claude, or Gemini and send it to your account.
                  </p>
                  <div className="mt-1 flex flex-wrap justify-center gap-2">
                    <V2ActionLink href="/manage/new" variant="primary" size="sm">
                      New game · Paste code
                    </V2ActionLink>
                    <V2ActionLink href="/ai" variant="secondary" size="sm">
                      Open AI creator guide
                    </V2ActionLink>
                  </div>
                </div>
              ) : visibleGames.length === 0 ? (
                <div className="rounded-[var(--radius)] border border-border bg-[var(--surface-secondary)] p-6 text-center flex flex-col items-center gap-2">
                  <p className="text-sm text-muted">No games match the current filter or search.</p>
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
                <ul className="flex flex-col gap-3">
                  {visibleGames.map((game) => {
                    const outcome = deriveGameBuildOutcome(game);
                    const showPreviewLink =
                      outcome.canPreviewDraft ||
                      (trustedPreviewEnabled && game.visibility === 'private' && game.status === 'draft');
                    const isDraftNeedingFix = outcome.needsAttention;

                    return (
                      <li
                        key={game.id}
                        className="rounded-[var(--radius)] border border-border bg-[var(--surface-secondary)] p-4 sm:p-5 flex flex-col gap-3 transition-colors hover:border-[var(--accent)]"
                      >
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div className="space-y-1.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <V2TextLink
                                href={`/games/${game.id}`}
                                className="font-semibold text-base sm:text-lg truncate"
                              >
                                {game.title}
                              </V2TextLink>
                              <Chip
                                variant="soft"
                                color={game.visibility === 'public' ? 'success' : 'accent'}
                              >
                                {game.visibility}
                              </Chip>
                              <Chip variant="secondary">{game.status.replace('_', ' ')}</Chip>
                              <Chip variant="soft" color={outcome.tone}>
                                {outcome.label}
                              </Chip>
                            </div>

                            <p className="text-xs text-muted flex flex-wrap items-center gap-x-2 gap-y-1">
                              {game.sourceDraft && (
                                <span>
                                  Draft saved{' '}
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
                                    : ''}{' '}
                                  · {game.latestRevision.engineId} {game.latestRevision.engineVersion}
                                </span>
                              ) : (
                                <span className="font-mono">· No published revisions yet</span>
                              )}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <V2ActionLink
                              href={`/manage/${game.id}`}
                              variant={isDraftNeedingFix ? 'primary' : 'secondary'}
                              size="sm"
                            >
                              {isDraftNeedingFix ? 'Fix & manage' : 'Manage'}
                            </V2ActionLink>

                            {showPreviewLink ? (
                              <V2ActionLink
                                href={`/manage/${game.id}/preview`}
                                variant="primary"
                                size="sm"
                              >
                                Play preview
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
                                Play live
                              </V2ActionLink>
                            )}

                            {game.sourceDraft && (
                              <V2ActionLink
                                href={`/manage/${game.id}/history`}
                                variant="outline"
                                size="sm"
                              >
                                History
                              </V2ActionLink>
                            )}

                            {stagedArtifactsEnabled && game.visibility === 'private' && (
                              <V2ActionLink
                                href={`/manage/${game.id}/artifacts`}
                                variant="ghost"
                                size="sm"
                              >
                                Files
                              </V2ActionLink>
                            )}
                          </div>
                        </div>

                        {outcome.needsAttention ? (
                          <Alert status="danger">
                            <Alert.Indicator />
                            <Alert.Content>
                              <Alert.Title>{outcome.label}</Alert.Title>
                              <Alert.Description>{outcome.detail}</Alert.Description>
                            </Alert.Content>
                          </Alert>
                        ) : (
                          <p className="text-xs text-muted">{outcome.detail}</p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card.Content>
          </Card>

          {/* AI Integrations & Connected Apps Card */}
          <Card>
            <Card.Header className="p-6 pb-3 border-b border-separator flex flex-row flex-wrap items-center justify-between gap-3">
              <div>
                <Card.Title className="text-xl font-normal">AI Integrations &amp; Connected Apps</Card.Title>
                <Card.Description>
                  Live status of delegated MCP write permissions for ChatGPT, Claude, and Gemini.
                </Card.Description>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {integrationState === 'ready' && (
                  <V2ActionLink href="/dashboard/connected-apps" variant="secondary" size="sm">
                    Manage permissions
                  </V2ActionLink>
                )}
                <V2ActionLink href="/ai" variant="outline" size="sm">
                  Setup guide ↗
                </V2ActionLink>
              </div>
            </Card.Header>
            <Card.Content className="p-6 flex flex-col gap-4">
              {integrationState === 'disabled' && (
                <p className="text-sm text-muted">
                  Delegated AI write permissions are not enabled in this environment. You can still generate code with
                  any AI assistant using the{' '}
                  <V2TextLink href="/ai" className="underline">
                    AI Game Guide
                  </V2TextLink>{' '}
                  and paste it into{' '}
                  <V2TextLink href="/manage/new" className="underline">
                    New game → Paste code
                  </V2TextLink>
                  .
                </p>
              )}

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

              {integrationState === 'ready' && delegation && (
                <>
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
                            <Chip variant="soft" color="success">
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
                </>
              )}
            </Card.Content>
          </Card>

          {/* Shared With Me Card */}
          <Card>
            <Card.Header className="p-6 pb-3 border-b border-separator flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <Card.Title className="text-xl font-normal">Shared with me</Card.Title>
                <Card.Description>
                  Private games friends explicitly granted your account access to play or test.
                </Card.Description>
              </div>
              <Chip variant="secondary">{sharedGames.length} shared</Chip>
            </Card.Header>
            <Card.Content className="p-6">
              {sharedGames.length === 0 ? (
                <p className="text-sm text-muted">No private games have been shared with your account yet.</p>
              ) : (
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {sharedGames.map((item) => (
                    <li
                      key={item.id}
                      className="rounded-[var(--radius)] border border-border bg-[var(--surface-secondary)] p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <V2TextLink href={`/games/${item.id}`} className="font-semibold text-base">
                            {item.title}
                          </V2TextLink>
                          <Chip variant="secondary">{item.genre}</Chip>
                          <Chip variant="soft" color="accent">
                            {item.grantType}
                          </Chip>
                        </div>
                        <p className="font-mono text-xs text-muted">
                          Shared by {item.ownerName}
                          {item.expiresAt
                            ? ` · Expires ${new Date(item.expiresAt).toLocaleDateString()}`
                            : ''}
                        </p>
                      </div>
                      <div className="flex justify-end">
                        <V2ActionLink href={`/games/${item.id}`} variant="secondary" size="sm">
                          Open game ↗
                        </V2ActionLink>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card.Content>
          </Card>
        </>
      )}

      <footer className="flex flex-wrap items-center justify-between gap-3 pt-2 text-xs text-muted border-t border-separator">
        <span>Local guest saves and offline cartridges are never silently imported or deleted.</span>
        <V2ActionLink href="/library" variant="secondary" size="sm">
          Continue playing ↗
        </V2ActionLink>
      </footer>
    </main>
  );
}
