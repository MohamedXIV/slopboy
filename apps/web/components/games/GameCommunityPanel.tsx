'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Alert,
  Button,
  Card,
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
  const [reportFeedback, setReportFeedback] = useState<{ kind: 'success' | 'danger'; text: string } | null>(null);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/games/${encodeURIComponent(gameId)}/ratings`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.ok) {
        const data = (await res.json()) as { summary: RatingSummary };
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
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rating: stars }),
      });
      if (!res.ok) {
        setRatingMessage('Unable to save your rating right now.');
        return;
      }
      const data = (await res.json()) as { summary: RatingSummary };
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
        const data = (await res.json()) as { summary: RatingSummary | null };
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
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category, details: details.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        const msg =
          data.error === 'ALREADY_REPORTED'
            ? 'You already have an open report on this game.'
            : data.error === 'REPORT_QUOTA_EXCEEDED'
              ? 'Daily report limit reached. Please try again tomorrow.'
              : 'Please describe the issue (at least 10 characters) and try again.';
        setReportFeedback({ kind: 'danger', text: msg });
        return;
      }
      setDetails('');
      setReportOpen(false);
      setReportFeedback({
        kind: 'success',
        text: 'Report submitted for administrator review. Thank you.',
      });
    } catch {
      setReportFeedback({ kind: 'danger', text: 'Network error while submitting report.' });
    } finally {
      setReportBusy(false);
    }
  }

  return (
    <Card className="mt-6">
      <Card.Header className="p-6 pb-4 border-b border-separator flex flex-row flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-accent">
            Community & Safety
          </p>
          <Card.Title className="mt-1 text-xl font-normal">Ratings & Activity</Card.Title>
        </div>
        {signedIn && !isOwner && (
          <Button
            size="sm"
            variant="ghost"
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
            <span className="text-sm text-muted">Loading ratings and play counts…</span>
          </div>
        ) : summary ? (
          <div className="flex flex-col gap-4">
            <dl className="grid grid-cols-3 gap-3">
              <div className="rounded-[18px] border border-border p-3">
                <dt className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted">Rating</dt>
                <dd className="mt-1 text-xl font-normal tabular-nums">
                  {summary.ratingCount > 0 ? `${summary.averageRating.toFixed(1)} / 5` : 'No ratings'}
                </dd>
                <p className="font-mono text-[11px] text-muted">{summary.ratingCount} total</p>
              </div>
              <div className="rounded-[18px] border border-border p-3">
                <dt className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted">Plays</dt>
                <dd className="mt-1 text-xl font-normal tabular-nums">{summary.playCount}</dd>
                <p className="font-mono text-[11px] text-muted">
                  {formatPlaytime(summary.totalPlaytimeMs)}
                </p>
              </div>
              <div className="rounded-[18px] border border-border p-3">
                <dt className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted">Library</dt>
                <dd className="mt-1 text-xl font-normal tabular-nums">{summary.libraryCount}</dd>
                <p className="font-mono text-[11px] text-muted">Saved</p>
              </div>
            </dl>

            {signedIn && !isOwner && (
              <div className="border-t border-separator pt-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm text-muted mr-1">Your rating:</span>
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
                      Clear
                    </Button>
                  )}
                </div>
                {ratingMessage && (
                  <span role="status" className="text-xs text-muted">
                    {ratingMessage}
                  </span>
                )}
              </div>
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
            className="border-t border-separator pt-4 flex flex-col gap-4"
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
              <Label>Details (10–1000 characters)</Label>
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
