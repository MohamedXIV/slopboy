'use client';

import {useCallback, useEffect, useState, type FormEvent} from 'react';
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
import {
  formatPlaytime,
  REPORT_CATEGORIES,
  type ReportCategory,
} from '../../server/community-contracts';
import {
  computeAverageSessionMs,
  formatRatingLabel,
  starDescriptor,
} from '../../lib/game-stats-contract';

interface RatingSummary {
  gameId: string;
  isOwner: boolean;
  averageRating: number;
  ratingCount: number;
  userRating: number | null;
  playCount: number;
  totalPlaytimeMs: number;
  libraryCount: number;
}

const CATEGORY_LABELS: Record<ReportCategory, string> = {
  safety: 'Safety or malicious behavior',
  copyright: 'Copyright or impersonation',
  broken: 'Broken or unplayable cartridge',
  harassment: 'Harassment or abusive content',
  spam: 'Spam or misleading listing',
  other: 'Other policy issue',
};

export default function GameCommunityPanel({
  gameId,
  isOwner,
  signedIn,
}: {
  gameId: string;
  isOwner: boolean;
  signedIn: boolean;
}) {
  const [summary, setSummary] = useState<RatingSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [ratingBusy, setRatingBusy] = useState(false);
  const [ratingMessage, setRatingMessage] = useState('');

  const [reportOpen, setReportOpen] = useState(false);
  const [category, setCategory] = useState<ReportCategory>('safety');
  const [details, setDetails] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [reportFeedback, setReportFeedback] = useState<{kind: 'success' | 'danger'; text: string} | null>(
    null,
  );

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/games/${encodeURIComponent(gameId)}/ratings`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.ok) {
        const data = (await res.json()) as {summary: RatingSummary};
        setSummary(data.summary);
      }
    } catch {
      // Optional enhancement; fail quietly without breaking metadata page.
    } finally {
      setLoading(false);
    }
  }, [gameId]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void loadSummary();
    });
    return () => {
      active = false;
    };
  }, [loadSummary]);

  async function submitRating(stars: number) {
    if (ratingBusy) return;
    setRatingBusy(true);
    setRatingMessage('');
    try {
      const res = await fetch(`/api/games/${encodeURIComponent(gameId)}/ratings`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({rating: stars}),
      });
      if (!res.ok) {
        setRatingMessage('Unable to save your rating right now.');
        return;
      }
      const data = (await res.json()) as {summary: RatingSummary};
      setSummary(data.summary);
      setRatingMessage(`Saved your ${stars}-star rating.`);
    } catch {
      setRatingMessage('Network error while saving rating.');
    } finally {
      setRatingBusy(false);
    }
  }

  async function clearRating() {
    if (ratingBusy) return;
    setRatingBusy(true);
    setRatingMessage('');
    try {
      const res = await fetch(`/api/games/${encodeURIComponent(gameId)}/ratings`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      if (res.ok) {
        const data = (await res.json()) as {summary: RatingSummary | null};
        if (data.summary) setSummary(data.summary);
        setRatingMessage('Removed your rating.');
      }
    } finally {
      setRatingBusy(false);
    }
  }

  async function handleReportSubmit(event: FormEvent) {
    event.preventDefault();
    if (reportBusy) return;
    setReportBusy(true);
    setReportFeedback(null);
    try {
      const res = await fetch(`/api/games/${encodeURIComponent(gameId)}/reports`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({category, details: details.trim()}),
      });
      const data = (await res.json().catch(() => ({}))) as {error?: string};
      if (!res.ok) {
        const msg =
          data.error === 'ALREADY_REPORTED'
            ? 'You already have an open report on this game.'
            : data.error === 'REPORT_QUOTA_EXCEEDED'
              ? 'Daily report limit reached. Please try again tomorrow.'
              : 'Please describe the issue (at least 10 characters) and try again.';
        setReportFeedback({kind: 'danger', text: msg});
        return;
      }
      setDetails('');
      setReportOpen(false);
      setReportFeedback({
        kind: 'success',
        text: 'Report submitted for administrator review. Thank you.',
      });
    } catch {
      setReportFeedback({kind: 'danger', text: 'Network error while submitting report.'});
    } finally {
      setReportBusy(false);
    }
  }

  const avgSessionMs = summary
    ? computeAverageSessionMs(summary.playCount, summary.totalPlaytimeMs)
    : 0;

  return (
    <Card>
      <Card.Header className="p-6 pb-4 border-b border-separator flex flex-row flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-accent">
            Community &amp; Safety
          </p>
          <Card.Title className="mt-1 text-xl font-normal">Player Stats &amp; Ratings</Card.Title>
          <Card.Description>
            Verified play sessions and one editable rating per player account.
          </Card.Description>
        </div>
        {signedIn && !isOwner && (
          <Button
            size="sm"
            variant={reportOpen ? 'secondary' : 'outline'}
            aria-expanded={reportOpen}
            onPress={() => {
              setReportOpen((prev) => !prev);
              setReportFeedback(null);
            }}
          >
            {reportOpen ? 'Close report form' : 'Report game'}
          </Button>
        )}
      </Card.Header>

      <Card.Content className="p-6 flex flex-col gap-5">
        {loading ? (
          <div className="flex items-center gap-3">
            <Spinner size="sm" />
            <span className="text-sm text-muted">Loading player stats and ratings…</span>
          </div>
        ) : summary ? (
          <div className="flex flex-col gap-5">
            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-[var(--radius)] border border-border bg-[var(--surface-secondary)] p-4">
                <dt className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted">Rating</dt>
                <dd className="mt-1 text-2xl font-semibold tabular-nums">
                  {formatRatingLabel(summary.averageRating, summary.ratingCount)}
                </dd>
                <p className="mt-1 font-mono text-[11px] text-muted">
                  {summary.ratingCount} {summary.ratingCount === 1 ? 'rating' : 'ratings'}
                </p>
              </div>

              <div className="rounded-[var(--radius)] border border-border bg-[var(--surface-secondary)] p-4">
                <dt className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted">
                  Play sessions
                </dt>
                <dd className="mt-1 text-2xl font-semibold tabular-nums">{summary.playCount}</dd>
                <p className="mt-1 font-mono text-[11px] text-muted">
                  {formatPlaytime(summary.totalPlaytimeMs)} total
                </p>
              </div>

              <div className="rounded-[var(--radius)] border border-border bg-[var(--surface-secondary)] p-4">
                <dt className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted">
                  Avg session
                </dt>
                <dd className="mt-1 text-2xl font-semibold tabular-nums">
                  {avgSessionMs > 0 ? formatPlaytime(avgSessionMs) : '—'}
                </dd>
                <p className="mt-1 font-mono text-[11px] text-muted">Genuine play duration</p>
              </div>

              <div className="rounded-[var(--radius)] border border-border bg-[var(--surface-secondary)] p-4">
                <dt className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted">
                  Library saves
                </dt>
                <dd className="mt-1 text-2xl font-semibold tabular-nums">{summary.libraryCount}</dd>
                <p className="mt-1 font-mono text-[11px] text-muted">Accounts saved</p>
              </div>
            </dl>

            {signedIn && !isOwner && (
              <div className="rounded-[var(--radius)] border border-border bg-[var(--surface-secondary)] p-4 flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-medium">Rate this game</span>
                  <Chip variant="soft" color={summary.userRating ? 'accent' : 'default'}>
                    {starDescriptor(summary.userRating)}
                  </Chip>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {[1, 2, 3, 4, 5].map((star) => {
                    const active = summary.userRating !== null && star <= summary.userRating;
                    return (
                      <Button
                        key={star}
                        size="sm"
                        variant={active ? 'primary' : 'outline'}
                        aria-label={`Rate ${star} out of 5 stars`}
                        aria-pressed={summary.userRating === star}
                        isDisabled={ratingBusy}
                        onPress={() => void submitRating(star)}
                      >
                        {star}★
                      </Button>
                    );
                  })}
                  {summary.userRating !== null && (
                    <Button
                      size="sm"
                      variant="ghost"
                      isDisabled={ratingBusy}
                      onPress={() => void clearRating()}
                    >
                      Clear rating
                    </Button>
                  )}
                </div>

                {ratingMessage && (
                  <p role="status" className="text-xs text-muted">
                    {ratingMessage}
                  </p>
                )}
              </div>
            )}

            {isOwner && (
              <p className="text-xs text-muted border-t border-separator pt-3">
                Creators cannot rate their own game. Open Manage game to review full analytics and friend shares.
              </p>
            )}

            {!signedIn && (
              <p className="text-xs text-muted border-t border-separator pt-3">
                Sign in with a verified account to rate or report games.
              </p>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted">Community ratings are currently unavailable.</p>
        )}

        {reportFeedback && (
          <Alert status={reportFeedback.kind === 'success' ? 'success' : 'danger'}>
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Description>{reportFeedback.text}</Alert.Description>
            </Alert.Content>
          </Alert>
        )}

        {reportOpen && signedIn && !isOwner && (
          <form
            onSubmit={handleReportSubmit}
            className="rounded-[var(--radius)] border border-border bg-[var(--surface-secondary)] p-5 flex flex-col gap-4"
          >
            <div>
              <h3 className="text-base font-semibold">Report this game</h3>
              <p className="text-xs text-muted">
                Reports are reviewed privately by Slopboy administrators and logged in the moderation audit trail.
              </p>
            </div>
            <Select
              fullWidth
              value={category}
              onChange={(val) => {
                if (val) setCategory(String(val) as ReportCategory);
              }}
            >
              <Label>Reason</Label>
              <Select.Trigger>
                <Select.Value />
                <Select.Indicator />
              </Select.Trigger>
              <Select.Popover>
                <ListBox>
                  {REPORT_CATEGORIES.map((cat) => (
                    <ListBox.Item key={cat} id={cat} textValue={CATEGORY_LABELS[cat]}>
                      {CATEGORY_LABELS[cat]}
                    </ListBox.Item>
                  ))}
                </ListBox>
              </Select.Popover>
            </Select>
            <TextField isRequired>
              <Label>Details ({details.trim().length}/1000 · min 10 characters)</Label>
              <TextArea
                rows={3}
                minLength={10}
                maxLength={1000}
                placeholder="Describe what happened or why this cartridge should be reviewed…"
                value={details}
                onChange={(e) => setDetails(e.target.value)}
              />
            </TextField>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="submit"
                variant="primary"
                size="sm"
                isPending={reportBusy}
                isDisabled={reportBusy || details.trim().length < 10}
              >
                Submit report
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onPress={() => setReportOpen(false)}
              >
                Cancel
              </Button>
            </div>
          </form>
        )}
      </Card.Content>
    </Card>
  );
}
