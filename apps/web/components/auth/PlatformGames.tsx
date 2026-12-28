'use client';

import {useCallback, useEffect, useMemo, useState} from 'react';
import {Alert, Button, Card, Chip, Input, Spinner, Tabs, TextField} from '@heroui/react';
import {V2ActionLink} from '../v2/V2RouteControls';
import GameManagementForm from './GameManagementForm';
import AdminReviewQueue from './AdminReviewQueue';
import AdminReportsQueue from './AdminReportsQueue';
import {
  summarizeAdminQueue,
  type AdminOverviewCounts,
  type AdminReportSummary,
  type AdminReviewGameSummary,
} from '../../lib/admin-moderation-ui';

interface PlatformGame {
  id: string;
  title: string;
  tagline: string | null;
  description: string | null;
  genre: string;
  status: string;
  visibility: string;
  revision_number: number | null;
  revision_status: string | null;
}

export default function PlatformGames() {
  const [games, setGames] = useState<PlatformGame[]>([]);
  const [overview, setOverview] = useState<AdminOverviewCounts>({
    pendingReviews: 0,
    publishedGames: 0,
    openReports: 0,
    platformGames: 0,
  });
  const [status, setStatus] = useState<'loading' | 'ready' | 'denied'>('loading');
  const [refreshing, setRefreshing] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [platformSearch, setPlatformSearch] = useState('');

  const loadConsole = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    else setStatus('loading');

    try {
      const [manageRes, reviewsRes, reportsRes] = await Promise.all([
        fetch('/api/manage/games', {credentials: 'same-origin', cache: 'no-store'}),
        fetch('/api/admin/reviews?status=all', {credentials: 'same-origin', cache: 'no-store'}),
        fetch('/api/admin/reports?status=all', {credentials: 'same-origin', cache: 'no-store'}),
      ]);

      if (!manageRes.ok || !reviewsRes.ok || !reportsRes.ok) {
        setStatus('denied');
        setRefreshing(false);
        return;
      }

      const [manageData, reviewsData, reportsData] = (await Promise.all([
        manageRes.json(),
        reviewsRes.json(),
        reportsRes.json(),
      ])) as [
        {games?: PlatformGame[]},
        {games?: AdminReviewGameSummary[]},
        {reports?: AdminReportSummary[]},
      ];

      const platformList = Array.isArray(manageData.games) ? manageData.games : [];
      const reviewList = Array.isArray(reviewsData.games) ? reviewsData.games : [];
      const reportList = Array.isArray(reportsData.reports) ? reportsData.reports : [];

      setGames(platformList);
      setOverview(summarizeAdminQueue(reviewList, reportList, platformList.length));
      setStatus('ready');
    } catch {
      setStatus('denied');
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void loadConsole(false);
    });
    return () => {
      active = false;
    };
  }, [loadConsole]);

  const filteredPlatformGames = useMemo(() => {
    const q = platformSearch.trim().toLowerCase();
    if (!q) return games;
    return games.filter((game) =>
      `${game.title} ${game.genre} ${game.status} ${game.visibility}`.toLowerCase().includes(q),
    );
  }, [games, platformSearch]);

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-10 sm:py-12 flex flex-col gap-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between border-b border-separator pb-6">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-accent">
              Slopboy · Operator Console
            </p>
            <Chip variant="soft" color="accent">
              Admin only
            </Chip>
          </div>
          <h1 className="text-3xl sm:text-4xl font-normal tracking-tight">
            Moderation &amp; Platform Console
          </h1>
          <p className="text-sm text-muted">
            Audited publication approvals, community report triage, and Slopboy-owned platform cartridges.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {status === 'ready' && (
            <Button
              size="sm"
              variant="secondary"
              isPending={refreshing}
              onPress={() => void loadConsole(true)}
            >
              Refresh counts
            </Button>
          )}
          <V2ActionLink href="/dashboard" variant="outline" size="sm">
            ← Dashboard
          </V2ActionLink>
        </div>
      </header>

      {status === 'loading' && (
        <Card>
          <Card.Content className="p-6 flex flex-row items-center gap-3">
            <Spinner size="sm" />
            <span role="status" className="text-sm text-muted">
              Verifying operator access…
            </span>
          </Card.Content>
        </Card>
      )}

      {status === 'denied' && (
        <Card>
          <Card.Header className="p-6 pb-2">
            <Card.Title className="text-xl font-normal">Operator access required</Card.Title>
            <Card.Description>
              This console is restricted to verified Slopboy administrators.
            </Card.Description>
          </Card.Header>
          <Card.Content className="p-6 pt-3">
            <Alert status="warning">
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Description>
                  <span role="status">Admin console unavailable or access denied.</span>
                </Alert.Description>
              </Alert.Content>
            </Alert>
          </Card.Content>
          <Card.Footer className="p-6 pt-0">
            <V2ActionLink href="/dashboard" variant="secondary" size="sm">
              Return to My Games
            </V2ActionLink>
          </Card.Footer>
        </Card>
      )}

      {status === 'ready' && (
        <>
          <section aria-label="Moderation overview" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-[var(--radius)] border border-border bg-[var(--surface)] p-4">
              <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted">Pending review</p>
              <p
                className={`mt-1.5 text-2xl font-semibold tabular-nums ${
                  overview.pendingReviews > 0 ? 'text-[var(--warning)]' : ''
                }`}
              >
                {overview.pendingReviews}
              </p>
              <p className="mt-1 text-xs text-muted">Submissions awaiting decision</p>
            </div>

            <div className="rounded-[var(--radius)] border border-border bg-[var(--surface)] p-4">
              <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted">Open reports</p>
              <p
                className={`mt-1.5 text-2xl font-semibold tabular-nums ${
                  overview.openReports > 0 ? 'text-[var(--danger)]' : ''
                }`}
              >
                {overview.openReports}
              </p>
              <p className="mt-1 text-xs text-muted">Community reports to triage</p>
            </div>

            <div className="rounded-[var(--radius)] border border-border bg-[var(--surface)] p-4">
              <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted">Published live</p>
              <p className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--success)]">
                {overview.publishedGames}
              </p>
              <p className="mt-1 text-xs text-muted">Approved public games</p>
            </div>

            <div className="rounded-[var(--radius)] border border-border bg-[var(--surface)] p-4">
              <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted">Platform catalog</p>
              <p className="mt-1.5 text-2xl font-semibold tabular-nums">{overview.platformGames}</p>
              <p className="mt-1 text-xs text-muted">Slopboy-owned cartridges</p>
            </div>
          </section>

          <Tabs defaultSelectedKey="reviews" className="flex flex-col gap-5">
            <Tabs.ListContainer>
              <Tabs.List aria-label="Admin console sections">
                <Tabs.Tab id="reviews">
                  <Tabs.Indicator />
                  Review queue{overview.pendingReviews > 0 ? ` (${overview.pendingReviews})` : ''}
                </Tabs.Tab>
                <Tabs.Tab id="reports">
                  <Tabs.Indicator />
                  Reports{overview.openReports > 0 ? ` (${overview.openReports})` : ''}
                </Tabs.Tab>
                <Tabs.Tab id="platform">
                  <Tabs.Indicator />
                  Platform games ({overview.platformGames})
                </Tabs.Tab>
              </Tabs.List>
            </Tabs.ListContainer>

            <Tabs.Panel id="reviews">
              <AdminReviewQueue onMutated={() => void loadConsole(true)} />
            </Tabs.Panel>

            <Tabs.Panel id="reports">
              <AdminReportsQueue onMutated={() => void loadConsole(true)} />
            </Tabs.Panel>

            <Tabs.Panel id="platform" className="flex flex-col gap-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-muted">
                  Manage first-party Slopboy cartridges owned by the platform system account.
                </p>
                <Button
                  size="sm"
                  variant={creating ? 'secondary' : 'primary'}
                  onPress={() => setCreating(!creating)}
                >
                  {creating ? 'Close form' : '+ New platform game'}
                </Button>
              </div>

              {creating && <GameManagementForm platform />}

              <Card>
                <Card.Header className="p-6 pb-4 border-b border-separator flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Card.Title className="text-xl font-normal">Managed catalog</Card.Title>
                    <Chip variant="secondary">{games.length} games</Chip>
                  </div>
                  {games.length > 0 && (
                    <div className="w-full sm:w-64">
                      <TextField aria-label="Search platform games">
                        <Input
                          value={platformSearch}
                          onChange={(e) => setPlatformSearch(e.target.value)}
                          placeholder="Filter platform games…"
                        />
                      </TextField>
                    </div>
                  )}
                </Card.Header>

                <Card.Content className="p-6">
                  {filteredPlatformGames.length === 0 ? (
                    <p className="text-sm text-muted">No platform games match this filter.</p>
                  ) : (
                    <ul className="flex flex-col gap-3">
                      {filteredPlatformGames.map((game) => (
                        <li
                          key={game.id}
                          className="rounded-[var(--radius)] border border-border bg-[var(--surface-secondary)] p-4 flex flex-col gap-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex flex-wrap items-center gap-2">
                              <strong className="text-base font-semibold">{game.title}</strong>
                              <Chip variant="secondary">{game.genre}</Chip>
                              <Chip variant="secondary">{game.status}</Chip>
                              <Chip
                                variant="soft"
                                color={game.visibility === 'public' ? 'success' : 'accent'}
                              >
                                {game.visibility}
                              </Chip>
                            </div>
                            <Button
                              size="sm"
                              variant={editing === game.id ? 'outline' : 'secondary'}
                              onPress={() => setEditing(editing === game.id ? null : game.id)}
                            >
                              {editing === game.id ? 'Close editor' : 'Edit metadata'}
                            </Button>
                          </div>

                          <p className="font-mono text-xs text-muted">
                            {game.revision_number
                              ? `Revision ${game.revision_number} · ${game.revision_status}`
                              : 'No cartridge revisions yet'}
                          </p>

                          {editing === game.id && (
                            <div className="pt-2 border-t border-separator">
                              <GameManagementForm
                                key={game.id}
                                gameId={game.id}
                                platform
                                existing={{
                                  title: game.title,
                                  tagline: game.tagline ?? '',
                                  description: game.description ?? '',
                                  genre: game.genre,
                                }}
                              />
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </Card.Content>
              </Card>
            </Tabs.Panel>
          </Tabs>
        </>
      )}
    </main>
  );
}
