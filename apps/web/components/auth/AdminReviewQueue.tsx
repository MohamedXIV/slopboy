'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Chip,
  Label,
  ListBox,
  Select,
  Spinner,
  TextArea,
  TextField,
} from '@heroui/react';
import { V2TextLink } from '../v2/V2RouteControls';

interface ReviewRevision {
  id: string;
  number: number;
  status: string;
  engineId: string;
  engineVersion: string;
  createdAt: string;
}

interface ReviewQueueGame {
  id: string;
  title: string;
  tagline: string | null;
  genre: string;
  status: string;
  visibility: string;
  updatedAt: string;
  currentPublishedRevisionId: string | null;
  ownerName: string;
  revisions: ReviewRevision[];
  openReports: number;
  lastReview: {
    decision: string;
    reason: string | null;
    reviewedAt: string;
  } | null;
}

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'review_pending', label: 'Pending review' },
  { id: 'published', label: 'Published' },
  { id: 'archived', label: 'Archived' },
] as const;

export default function AdminReviewQueue() {
  const [filter, setFilter] = useState<'all' | 'review_pending' | 'published' | 'archived'>('review_pending');
  const [games, setGames] = useState<ReviewQueueGame[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedRevision, setSelectedRevision] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyGameId, setBusyGameId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'danger'; text: string } | null>(null);

  const loadQueue = useCallback(async (statusFilter: string) => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/admin/reviews?status=${encodeURIComponent(statusFilter)}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!res.ok) throw Error('Review queue unavailable or access denied.');
      const data = (await res.json()) as { games: ReviewQueueGame[] };
      const list = Array.isArray(data.games) ? data.games : [];
      setGames(list);
      setSelectedRevision((prev) => {
        const next = { ...prev };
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

  async function decide(
    game: ReviewQueueGame,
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
        text: 'Please provide a moderation note (at least 5 characters) before rejecting or unpublishing.',
      });
      return;
    }

    setBusyGameId(game.id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/reviews/${encodeURIComponent(game.id)}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision,
          revisionId: revId,
          reason: reason || null,
        }),
      });
      if (!res.ok) {
        setFeedback({ kind: 'danger', text: `Failed to apply "${decision}" to ${game.title}.` });
        return;
      }
      setFeedback({
        kind: 'success',
        text: `Recorded audited "${decision}" decision for "${game.title}".`,
      });
      setNotes((prev) => ({ ...prev, [game.id]: '' }));
      await loadQueue(filter);
    } catch {
      setFeedback({ kind: 'danger', text: 'Network error while applying moderation decision.' });
    } finally {
      setBusyGameId(null);
    }
  }

  return (
    <Card>
      <Card.Header className="p-6 pb-4 border-b border-separator flex flex-row flex-wrap items-center justify-between gap-3">
        <div>
          <Card.Title className="text-xl font-normal">Publication Review Queue</Card.Title>
          <Card.Description>
            Approve a verified immutable revision for public discovery, reject to draft, or revoke public visibility.
          </Card.Description>
        </div>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Review queue filter">
          {FILTERS.map((item) => (
            <Button
              key={item.id}
              size="sm"
              variant={filter === item.id ? 'primary' : 'secondary'}
              onPress={() => setFilter(item.id)}
            >
              {item.label}
            </Button>
          ))}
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
          <div className="flex items-center gap-3">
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
        ) : games.length === 0 ? (
          <p className="text-sm text-muted">No games match this moderation filter.</p>
        ) : (
          <ul className="divide-y divide-border">
            {games.map((game) => (
              <li key={game.id} className="py-5 first:pt-0 last:pb-0 flex flex-col gap-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <V2TextLink href={`/games/${game.id}`} className="text-base font-semibold">
                        {game.title}
                      </V2TextLink>
                      <Chip variant="secondary">{game.genre}</Chip>
                      <Chip variant="secondary">{game.status}</Chip>
                      <Chip variant="soft" color={game.visibility === 'public' ? 'success' : 'accent'}>
                        {game.visibility}
                      </Chip>
                      {game.openReports > 0 && (
                        <Chip variant="soft" color="danger">
                          {`${game.openReports} open ${game.openReports === 1 ? 'report' : 'reports'}`}
                        </Chip>
                      )}
                    </div>
                    <p className="font-mono text-xs text-muted">
                      Owner: {game.ownerName} · Updated {new Date(game.updatedAt).toLocaleString()}
                    </p>
                    {game.lastReview && (
                      <p className="text-xs text-muted">
                        Last review: <strong>{game.lastReview.decision}</strong>
                        {game.lastReview.reason ? ` — ${game.lastReview.reason}` : ''}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Select
                    fullWidth
                    value={selectedRevision[game.id] ?? ''}
                    isDisabled={game.revisions.length === 0}
                    onChange={(val) => {
                      if (val) setSelectedRevision((prev) => ({ ...prev, [game.id]: String(val) }));
                    }}
                  >
                    <Label>Target revision</Label>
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

                  <TextField>
                    <Label>Moderation note (required to reject/unpublish)</Label>
                    <TextArea
                      rows={2}
                      maxLength={500}
                      placeholder="Audit note visible to the creator…"
                      value={notes[game.id] ?? ''}
                      onChange={(e) => setNotes((prev) => ({ ...prev, [game.id]: e.target.value }))}
                    />
                  </TextField>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    isPending={busyGameId === game.id}
                    isDisabled={busyGameId !== null || game.revisions.length === 0}
                    onPress={() => void decide(game, 'approve')}
                  >
                    Approve & publish
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    isDisabled={busyGameId !== null}
                    onPress={() => void decide(game, 'reject')}
                  >
                    Reject to draft
                  </Button>
                  {game.visibility === 'public' && (
                    <Button
                      size="sm"
                      variant="outline"
                      isDisabled={busyGameId !== null}
                      onPress={() => void decide(game, 'unpublish')}
                    >
                      Unpublish
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card.Content>
    </Card>
  );
}
