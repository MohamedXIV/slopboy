'use client';

import {useCallback, useEffect, useMemo, useState} from 'react';
import {
  Alert,
  Button,
  Card,
  Chip,
  Input,
  Label,
  ListBox,
  Select,
  Spinner,
  TextArea,
  TextField,
} from '@heroui/react';
import {V2ActionLink, V2TextLink} from '../v2/V2RouteControls';
import {
  filterReviewQueueGames,
  formatAdminTimestamp,
  REVIEW_REASON_PRESETS,
  type AdminReviewGameSummary,
} from '../../lib/admin-moderation-ui';

const FILTERS = [
  {id: 'review_pending', label: 'Pending review'},
  {id: 'published', label: 'Published'},
  {id: 'archived', label: 'Archived'},
  {id: 'all', label: 'All'},
] as const;

export default function AdminReviewQueue({onMutated}: {onMutated?: () => void}) {
  const [filter, setFilter] = useState<'all' | 'review_pending' | 'published' | 'archived'>('review_pending');
  const [searchQuery, setSearchQuery] = useState('');
  const [games, setGames] = useState<AdminReviewGameSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedRevision, setSelectedRevision] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [confirmUnpublishId, setConfirmUnpublishId] = useState<string | null>(null);
  const [busyGameId, setBusyGameId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{kind: 'success' | 'danger'; text: string} | null>(null);

  const loadQueue = useCallback(async (statusFilter: string) => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/admin/reviews?status=${encodeURIComponent(statusFilter)}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!res.ok) throw Error('Review queue unavailable or access denied.');
      const data = (await res.json()) as {games: AdminReviewGameSummary[]};
      const list = Array.isArray(data.games) ? data.games : [];
      setGames(list);
      setSelectedRevision((prev) => {
        const next = {...prev};
        for (const item of list) {
          if (!next[item.id] && item.revisions[0]) {
            next[item.id] = item.revisions[0].id;
          }
        }
        return next;
      });
    } catch {
      setError('Review queue unavailable or access denied.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void loadQueue(filter);
    });
    return () => {
      active = false;
    };
  }, [filter, loadQueue]);

  const visibleGames = useMemo(
    () => filterReviewQueueGames(games, searchQuery),
    [games, searchQuery],
  );

  async function decide(
    game: AdminReviewGameSummary,
    decision: 'approve' | 'reject' | 'unpublish' | 'archive',
  ) {
    if (busyGameId) return;
    const revId = selectedRevision[game.id] ?? game.revisions[0]?.id ?? null;
    const reason = (notes[game.id] ?? '').trim();

    if (decision === 'approve' && !revId) {
      setFeedback({
        kind: 'danger',
        text: `Cannot approve "${game.title}" without a built immutable revision.`,
      });
      return;
    }
    if ((decision === 'reject' || decision === 'unpublish') && reason.length < 5) {
      setFeedback({
        kind: 'danger',
        text: 'Add a moderation note (at least 5 characters) before rejecting or unpublishing.',
      });
      return;
    }

    setBusyGameId(game.id);
    setFeedback(null);
    setConfirmUnpublishId(null);
    try {
      const res = await fetch(`/api/admin/reviews/${encodeURIComponent(game.id)}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          decision,
          revisionId: revId,
          reason: reason || null,
        }),
      });
      if (!res.ok) {
        setFeedback({kind: 'danger', text: `Failed to apply "${decision}" to ${game.title}.`});
        return;
      }
      setFeedback({
        kind: 'success',
        text: `Recorded audited "${decision}" decision for "${game.title}".`,
      });
      setNotes((prev) => ({...prev, [game.id]: ''}));
      await loadQueue(filter);
      onMutated?.();
    } catch {
      setFeedback({kind: 'danger', text: 'Network error while applying moderation decision.'});
    } finally {
      setBusyGameId(null);
    }
  }

  return (
    <Card>
      <Card.Header className="p-6 pb-4 border-b border-separator flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <Card.Title className="text-xl font-normal">Publication Review Queue</Card.Title>
            <Card.Description>
              Approve an immutable revision for public discovery, reject to private draft, or safely revoke public access.
            </Card.Description>
          </div>
          <Button
            size="sm"
            variant="secondary"
            isPending={loading}
            onPress={() => void loadQueue(filter)}
          >
            Refresh
          </Button>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Review queue filter">
            {FILTERS.map((item) => (
              <Button
                key={item.id}
                size="sm"
                variant={filter === item.id ? 'primary' : 'secondary'}
                onPress={() => {
                  setConfirmUnpublishId(null);
                  setFilter(item.id);
                }}
              >
                {item.label}
              </Button>
            ))}
          </div>
          <div className="w-full sm:w-64">
            <TextField aria-label="Search review queue">
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search title, creator, genre…"
              />
            </TextField>
          </div>
        </div>
      </Card.Header>

      <Card.Content className="p-6 flex flex-col gap-4">
        {feedback && (
          <Alert status={feedback.kind === 'success' ? 'success' : 'danger'}>
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Description>{feedback.text}</Alert.Description>
            </Alert.Content>
          </Alert>
        )}

        {loading ? (
          <div className="flex items-center gap-3 py-4">
            <Spinner size="sm" />
            <span className="text-sm text-muted">Loading moderation queue…</span>
          </div>
        ) : error ? (
          <Alert status="warning">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Description>{error}</Alert.Description>
            </Alert.Content>
          </Alert>
        ) : visibleGames.length === 0 ? (
          <div className="rounded-[var(--radius)] border border-dashed border-border bg-[var(--surface-secondary)] p-8 text-center">
            <p className="text-sm text-muted">No games match this moderation filter.</p>
          </div>
        ) : (
          <ul className="flex flex-col gap-4">
            {visibleGames.map((game) => {
              const awaitingUnpublishConfirm = confirmUnpublishId === game.id;
              return (
                <li
                  key={game.id}
                  className="rounded-[var(--radius)] border border-border bg-[var(--surface-secondary)] p-4 sm:p-5 flex flex-col gap-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <V2TextLink href={`/games/${game.id}`} className="text-base sm:text-lg font-semibold">
                          {game.title}
                        </V2TextLink>
                        <Chip variant="secondary">{game.genre}</Chip>
                        <Chip
                          variant="soft"
                          color={
                            game.status === 'review_pending'
                              ? 'warning'
                              : game.status === 'published'
                                ? 'success'
                                : 'default'
                          }
                        >
                          {game.status.replace('_', ' ')}
                        </Chip>
                        <Chip
                          variant="soft"
                          color={game.visibility === 'public' ? 'success' : 'accent'}
                        >
                          {game.visibility}
                        </Chip>
                        {game.openReports > 0 && (
                          <Chip variant="soft" color="danger">
                            {`${game.openReports} open ${game.openReports === 1 ? 'report' : 'reports'}`}
                          </Chip>
                        )}
                      </div>

                      <p className="font-mono text-xs text-muted">
                        Creator: {game.ownerName} · Updated {formatAdminTimestamp(game.updatedAt)}
                      </p>

                      {game.lastReview && (
                        <p className="text-xs text-muted rounded-[var(--field-radius)] border border-border bg-[var(--surface)] px-3 py-2">
                          Last audit: <strong>{game.lastReview.decision}</strong>
                          {game.lastReview.reason ? ` — ${game.lastReview.reason}` : ''}
                        </p>
                      )}
                    </div>

                    <V2ActionLink href={`/games/${game.id}`} variant="ghost" size="sm">
                      Inspect page ↗
                    </V2ActionLink>
                  </div>

                  {game.revisions.length === 0 && (
                    <Alert status="warning">
                      <Alert.Indicator />
                      <Alert.Content>
                        <Alert.Description>
                          No built immutable revision is attached yet. Approval stays disabled until a revision exists.
                        </Alert.Description>
                      </Alert.Content>
                    </Alert>
                  )}

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <Select
                      fullWidth
                      value={selectedRevision[game.id] ?? ''}
                      isDisabled={game.revisions.length === 0}
                      onChange={(val) => {
                        if (val) setSelectedRevision((prev) => ({...prev, [game.id]: String(val)}));
                      }}
                    >
                      <Label>Target immutable revision</Label>
                      <Select.Trigger>
                        <Select.Value>
                          {game.revisions.length === 0 ? 'No built revisions yet' : undefined}
                        </Select.Value>
                        <Select.Indicator />
                      </Select.Trigger>
                      <Select.Popover>
                        <ListBox>
                          {game.revisions.map((rev) => {
                            const label = `Rev ${rev.number} · ${rev.engineId} ${rev.engineVersion} (${rev.status})`;
                            return (
                              <ListBox.Item key={rev.id} id={rev.id} textValue={label}>
                                {label}
                              </ListBox.Item>
                            );
                          })}
                        </ListBox>
                      </Select.Popover>
                    </Select>

                    <div className="flex flex-col gap-2">
                      <TextField>
                        <Label>Audit note (required to reject or unpublish)</Label>
                        <TextArea
                          rows={2}
                          maxLength={500}
                          placeholder="Recorded in audit log and visible to the creator…"
                          value={notes[game.id] ?? ''}
                          onChange={(e) => setNotes((prev) => ({...prev, [game.id]: e.target.value}))}
                        />
                      </TextField>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {REVIEW_REASON_PRESETS.map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => setNotes((prev) => ({...prev, [game.id]: preset.text}))}
                            className="rounded-full border border-border bg-[var(--surface)] px-2.5 py-1 text-[11px] text-muted transition-colors hover:border-[var(--accent)] hover:text-[var(--foreground)]"
                          >
                            + {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-separator">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant="primary"
                        isPending={busyGameId === game.id}
                        isDisabled={busyGameId !== null || game.revisions.length === 0}
                        onPress={() => void decide(game, 'approve')}
                      >
                        Approve &amp; publish
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        isDisabled={busyGameId !== null}
                        onPress={() => void decide(game, 'reject')}
                      >
                        Reject to draft
                      </Button>
                    </div>

                    {game.visibility === 'public' && (
                      <div className="flex flex-wrap items-center gap-2">
                        {awaitingUnpublishConfirm ? (
                          <>
                            <Button
                              size="sm"
                              variant="primary"
                              isPending={busyGameId === game.id}
                              isDisabled={busyGameId !== null}
                              onPress={() => void decide(game, 'unpublish')}
                            >
                              Confirm revoke public access
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              isDisabled={busyGameId !== null}
                              onPress={() => setConfirmUnpublishId(null)}
                            >
                              Cancel
                            </Button>
                          </>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            isDisabled={busyGameId !== null}
                            onPress={() => setConfirmUnpublishId(game.id)}
                          >
                            Revoke &amp; unpublish
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card.Content>
    </Card>
  );
}
