'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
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
  TextField,
} from '@heroui/react';
import {
  canCreatorSubmitForReview,
  canCreatorWithdrawReview,
  formatPlaytime,
  SHARE_GRANT_TYPES,
  type ShareGrantType,
} from '../../server/community-contracts';

interface ShareItem {
  userId: string;
  displayName: string;
  maskedEmail: string;
  grantType: ShareGrantType;
  createdAt: string;
  expiresAt: string | null;
}

interface OwnerStats {
  gameId: string;
  status: string;
  visibility: string;
  playCount: number;
  totalPlaytimeMs: number;
  lastPlayedAt: string | null;
  libraryAdds: number;
  averageRating: number;
  ratingCount: number;
  activeShares: number;
  openReports: number;
  lastReview: {
    decision: string;
    reason: string | null;
    createdAt: string;
  } | null;
}

const EXPIRY_OPTIONS = [
  { id: 'none', label: 'No expiry' },
  { id: '7', label: '7 days' },
  { id: '30', label: '30 days' },
  { id: '90', label: '90 days' },
] as const;

export default function GameSharingAndStatsPanel({ gameId }: { gameId: string }) {
  const [stats, setStats] = useState<OwnerStats | null>(null);
  const [shares, setShares] = useState<ShareItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [email, setEmail] = useState('');
  const [grantType, setGrantType] = useState<ShareGrantType>('friend');
  const [expiry, setExpiry] = useState<string>('30');
  const [shareBusy, setShareBusy] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<{ kind: 'success' | 'danger'; text: string } | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewFeedback, setReviewFeedback] = useState<{ kind: 'success' | 'danger'; text: string } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [statsRes, sharesRes] = await Promise.all([
        fetch(`/api/manage/games/${encodeURIComponent(gameId)}/stats`, {
          credentials: 'same-origin',
          cache: 'no-store',
        }),
        fetch(`/api/manage/games/${encodeURIComponent(gameId)}/shares`, {
          credentials: 'same-origin',
          cache: 'no-store',
        }),
      ]);
      if (statsRes.ok) {
        const data = (await statsRes.json()) as { stats: OwnerStats };
        setStats(data.stats);
      } else {
        setLoadError('Creator stats are temporarily unavailable.');
      }
      if (sharesRes.ok) {
        const data = (await sharesRes.json()) as { shares: ShareItem[] };
        setShares(Array.isArray(data.shares) ? data.shares : []);
      }
    } catch {
      setLoadError('Creator stats and sharing could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [gameId]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void loadAll();
    });
    return () => {
      active = false;
    };
  }, [loadAll]);

  async function handleGrant(event: FormEvent) {
    event.preventDefault();
    if (shareBusy) return;
    setShareBusy(true);
    setShareFeedback(null);
    try {
      const expiresInDays = expiry === 'none' ? null : Number(expiry);
      const res = await fetch(`/api/manage/games/${encodeURIComponent(gameId)}/shares`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), grantType, expiresInDays }),
      });
      const data = (await res.json().catch(() => ({}))) as { share?: ShareItem; error?: string };
      if (!res.ok || !data.share) {
        const msg =
          data.error === 'RECIPIENT_UNAVAILABLE'
            ? 'No verified Slopboy account matches that email (or it is your own account).'
            : data.error === 'SHARE_LIMIT_REACHED'
              ? 'Maximum active friend shares reached for this game.'
              : 'Unable to grant access. Check the email address and try again.';
        setShareFeedback({ kind: 'danger', text: msg });
        return;
      }
      setEmail('');
      setShareFeedback({
        kind: 'success',
        text: `Shared with ${data.share.displayName} (${data.share.grantType}).`,
      });
      await loadAll();
    } catch {
      setShareFeedback({ kind: 'danger', text: 'Network error while granting access.' });
    } finally {
      setShareBusy(false);
    }
  }

  async function handleRevoke(item: ShareItem) {
    if (revokingId) return;
    setRevokingId(item.userId);
    setShareFeedback(null);
    try {
      const res = await fetch(`/api/manage/games/${encodeURIComponent(gameId)}/shares`, {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: item.userId }),
      });
      if (!res.ok) {
        setShareFeedback({ kind: 'danger', text: 'Unable to revoke access right now.' });
        return;
      }
      setShares((prev) => prev.filter((s) => s.userId !== item.userId));
      setShareFeedback({ kind: 'success', text: `Revoked access for ${item.displayName}.` });
      await loadAll();
    } catch {
      setShareFeedback({ kind: 'danger', text: 'Network error while revoking access.' });
    } finally {
      setRevokingId(null);
    }
  }

  async function handleReviewAction(action: 'submit' | 'withdraw') {
    if (reviewBusy) return;
    setReviewBusy(true);
    setReviewFeedback(null);
    try {
      const res = await fetch(`/api/manage/games/${encodeURIComponent(gameId)}/review`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      if (!res.ok) {
        const msg =
          action === 'submit'
            ? 'Save a validated source draft or cartridge revision before submitting for public review.'
            : 'Unable to withdraw review submission right now.';
        setReviewFeedback({ kind: 'danger', text: msg });
        return;
      }
      setReviewFeedback({
        kind: 'success',
        text:
          action === 'submit'
            ? 'Submitted for admin review. Your game stays private until approved.'
            : 'Review submission withdrawn. Your game is back in draft state.',
      });
      await loadAll();
    } catch {
      setReviewFeedback({ kind: 'danger', text: 'Network error while updating review status.' });
    } finally {
      setReviewBusy(false);
    }
  }

  if (loading) {
    return (
      <Card>
        <Card.Content className="p-6 flex flex-row items-center gap-3">
          <Spinner size="sm" />
          <span className="text-sm text-muted">Loading analytics, sharing, and review status…</span>
        </Card.Content>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {/* #37 Creator Analytics + #38 Review Submission */}
      <Card>
        <Card.Header className="p-6 pb-4 border-b border-separator flex flex-row flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-accent">
              Analytics & Release Status
            </p>
            <Card.Title className="mt-1 text-xl font-normal">Performance & Publication</Card.Title>
          </div>
          {stats && (
            <div className="flex flex-wrap items-center gap-2">
              <Chip variant="secondary">{stats.status}</Chip>
              <Chip variant="soft" color={stats.visibility === 'public' ? 'success' : 'accent'}>
                {stats.visibility}
              </Chip>
            </div>
          )}
        </Card.Header>

        <Card.Content className="p-6 flex flex-col gap-5">
          {loadError && (
            <Alert status="warning">
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Description>{loadError}</Alert.Description>
              </Alert.Content>
            </Alert>
          )}

          {stats && (
            <>
              <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-[18px] border border-border p-3.5">
                  <dt className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted">Plays</dt>
                  <dd className="mt-1 text-2xl font-normal tabular-nums">{stats.playCount}</dd>
                  <p className="mt-0.5 font-mono text-[11px] text-muted">
                    {formatPlaytime(stats.totalPlaytimeMs)} total
                  </p>
                </div>
                <div className="rounded-[18px] border border-border p-3.5">
                  <dt className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted">Rating</dt>
                  <dd className="mt-1 text-2xl font-normal tabular-nums">
                    {stats.ratingCount > 0 ? `${stats.averageRating.toFixed(1)} / 5` : '—'}
                  </dd>
                  <p className="mt-0.5 font-mono text-[11px] text-muted">
                    {stats.ratingCount} {stats.ratingCount === 1 ? 'rating' : 'ratings'}
                  </p>
                </div>
                <div className="rounded-[18px] border border-border p-3.5">
                  <dt className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted">
                    Library adds
                  </dt>
                  <dd className="mt-1 text-2xl font-normal tabular-nums">{stats.libraryAdds}</dd>
                  <p className="mt-0.5 font-mono text-[11px] text-muted">Saved players</p>
                </div>
                <div className="rounded-[18px] border border-border p-3.5">
                  <dt className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted">
                    Friend shares
                  </dt>
                  <dd className="mt-1 text-2xl font-normal tabular-nums">{stats.activeShares}</dd>
                  <p className="mt-0.5 font-mono text-[11px] text-muted">
                    {stats.openReports > 0 ? `${stats.openReports} open reports` : 'No open reports'}
                  </p>
                </div>
              </dl>

              {stats.lastReview && (
                <div className="rounded-[18px] border border-border p-4 flex flex-col gap-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted">
                      Latest moderation review · {stats.lastReview.decision}
                    </span>
                    <time
                      dateTime={stats.lastReview.createdAt}
                      className="font-mono text-[11px] text-muted"
                    >
                      {new Date(stats.lastReview.createdAt).toLocaleDateString()}
                    </time>
                  </div>
                  {stats.lastReview.reason && (
                    <p className="text-sm leading-relaxed">{stats.lastReview.reason}</p>
                  )}
                </div>
              )}

              {reviewFeedback && (
                <Alert status={reviewFeedback.kind === 'success' ? 'success' : 'danger'}>
                  <Alert.Indicator />
                  <Alert.Content>
                    <Alert.Description>{reviewFeedback.text}</Alert.Description>
                  </Alert.Content>
                </Alert>
              )}

              <div className="border-t border-separator pt-4 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-muted max-w-md">
                  Public discovery requires admin review of a verified revision. Private drafts never
                  appear in the public catalog.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {canCreatorSubmitForReview(stats.status, stats.visibility) && (
                    <Button
                      size="sm"
                      variant="primary"
                      isPending={reviewBusy}
                      isDisabled={reviewBusy}
                      onPress={() => void handleReviewAction('submit')}
                    >
                      Submit for review
                    </Button>
                  )}
                  {canCreatorWithdrawReview(stats.status, stats.visibility) && (
                    <Button
                      size="sm"
                      variant="secondary"
                      isPending={reviewBusy}
                      isDisabled={reviewBusy}
                      onPress={() => void handleReviewAction('withdraw')}
                    >
                      Withdraw review
                    </Button>
                  )}
                </div>
              </div>
            </>
          )}
        </Card.Content>
      </Card>

      {/* #35 Private Friend Sharing */}
      <Card>
        <Card.Header className="p-6 pb-4 border-b border-separator flex flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-accent">
              Private Access Grants
            </p>
            <Card.Title className="mt-1 text-xl font-normal">Share with Friends</Card.Title>
            <Card.Description>
              Grant explicit, revocable access to verified Slopboy accounts while your game stays private.
            </Card.Description>
          </div>
          <span className="font-mono text-xs text-muted">{shares.length} active</span>
        </Card.Header>

        <Card.Content className="p-6 flex flex-col gap-5">
          <form onSubmit={handleGrant} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-5">
              <TextField isRequired>
                <Label>Friend email</Label>
                <Input
                  type="email"
                  placeholder="friend@example.com"
                  value={email}
                  maxLength={254}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </TextField>
            </div>

            <div className="sm:col-span-3">
              <Select
                fullWidth
                value={grantType}
                onChange={(val) => {
                  if (val) setGrantType(String(val) as ShareGrantType);
                }}
              >
                <Label>Role</Label>
                <Select.Trigger>
                  <Select.Value />
                  <Select.Indicator />
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    {SHARE_GRANT_TYPES.map((role) => (
                      <ListBox.Item key={role} id={role} textValue={role}>
                        {role}
                      </ListBox.Item>
                    ))}
                  </ListBox>
                </Select.Popover>
              </Select>
            </div>

            <div className="sm:col-span-2">
              <Select
                fullWidth
                value={expiry}
                onChange={(val) => {
                  if (val) setExpiry(String(val));
                }}
              >
                <Label>Expiry</Label>
                <Select.Trigger>
                  <Select.Value />
                  <Select.Indicator />
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    {EXPIRY_OPTIONS.map((opt) => (
                      <ListBox.Item key={opt.id} id={opt.id} textValue={opt.label}>
                        {opt.label}
                      </ListBox.Item>
                    ))}
                  </ListBox>
                </Select.Popover>
              </Select>
            </div>

            <div className="sm:col-span-2">
              <Button
                type="submit"
                variant="primary"
                className="w-full"
                isPending={shareBusy}
                isDisabled={shareBusy || !email.trim()}
              >
                Share
              </Button>
            </div>
          </form>

          {shareFeedback && (
            <Alert status={shareFeedback.kind === 'success' ? 'success' : 'danger'}>
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Description>{shareFeedback.text}</Alert.Description>
              </Alert.Content>
            </Alert>
          )}

          {shares.length === 0 ? (
            <p className="text-sm text-muted">
              No friends have access yet. Only your account can view this private draft.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {shares.map((item) => (
                <li
                  key={item.userId}
                  className="py-3 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex flex-col gap-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold">{item.displayName}</span>
                      <Chip variant="secondary">{item.grantType}</Chip>
                    </div>
                    <p className="font-mono text-[11px] text-muted">
                      {item.maskedEmail}
                      {item.expiresAt
                        ? ` · Expires ${new Date(item.expiresAt).toLocaleDateString()}`
                        : ' · No expiry'}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Revoke access for ${item.displayName}`}
                    isPending={revokingId === item.userId}
                    isDisabled={revokingId !== null}
                    onPress={() => void handleRevoke(item)}
                  >
                    Revoke
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card.Content>
      </Card>
    </div>
  );
}
