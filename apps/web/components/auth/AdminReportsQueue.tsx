'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Chip, Label, Spinner, TextArea, TextField } from '@heroui/react';
import { V2TextLink } from '../v2/V2RouteControls';
import type { ReportCategory, ReportStatus } from '../../server/community-contracts';

interface AdminReport {
  id: string;
  gameId: string;
  gameTitle: string;
  gameStatus: string;
  gameVisibility: string;
  reporterName: string;
  category: ReportCategory;
  details: string;
  status: ReportStatus;
  resolutionNote: string | null;
  reviewerName: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

const REPORT_FILTERS: readonly { id: 'all' | ReportStatus; label: string }[] = [
  { id: 'open', label: 'Open' },
  { id: 'reviewing', label: 'Reviewing' },
  { id: 'resolved', label: 'Resolved' },
  { id: 'dismissed', label: 'Dismissed' },
  { id: 'all', label: 'All' },
];

export default function AdminReportsQueue() {
  const [filter, setFilter] = useState<'all' | ReportStatus>('open');
  const [reports, setReports] = useState<AdminReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'danger'; text: string } | null>(null);

  const loadReports = useCallback(async (statusFilter: string) => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/admin/reports?status=${encodeURIComponent(statusFilter)}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!res.ok) throw Error('Reports inbox unavailable or access denied.');
      const data = (await res.json()) as { reports: AdminReport[] };
      setReports(Array.isArray(data.reports) ? data.reports : []);
    } catch {
      setError('Reports inbox unavailable or access denied.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void loadReports(filter);
    });
    return () => {
      active = false;
    };
  }, [filter, loadReports]);

  async function updateReport(
    report: AdminReport,
    status: 'reviewing' | 'resolved' | 'dismissed',
    unpublishGame = false,
  ) {
    if (busyId) return;
    const resolutionNote = (notes[report.id] ?? report.resolutionNote ?? '').trim();
    if (unpublishGame && resolutionNote.length < 5) {
      setFeedback({
        kind: 'danger',
        text: 'Provide a resolution note (at least 5 characters) when unpublishing a game.',
      });
      return;
    }

    setBusyId(report.id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/reports/${encodeURIComponent(report.id)}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status,
          resolutionNote: resolutionNote || null,
          unpublishGame,
        }),
      });
      if (!res.ok) {
        setFeedback({ kind: 'danger', text: 'Unable to update report status.' });
        return;
      }
      setFeedback({
        kind: 'success',
        text: unpublishGame
          ? `Report resolved and "${report.gameTitle}" was removed from public discovery.`
          : `Report marked as ${status}.`,
      });
      await loadReports(filter);
    } catch {
      setFeedback({ kind: 'danger', text: 'Network error while updating report.' });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Card>
      <Card.Header className="p-6 pb-4 border-b border-separator flex flex-row flex-wrap items-center justify-between gap-3">
        <div>
          <Card.Title className="text-xl font-normal">Player Reports</Card.Title>
          <Card.Description>
            Triage community safety, copyright, and broken-cartridge reports with audited outcomes.
          </Card.Description>
        </div>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Report status filter">
          {REPORT_FILTERS.map((item) => (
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
            <span className="text-sm text-muted">Loading player reports…</span>
          </div>
        ) : error ? (
          <Alert status="warning">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Description>{error}</Alert.Description>
            </Alert.Content>
          </Alert>
        ) : reports.length === 0 ? (
          <p className="text-sm text-muted">No reports match this status filter.</p>
        ) : (
          <ul className="divide-y divide-border">
            {reports.map((report) => (
              <li key={report.id} className="py-5 first:pt-0 last:pb-0 flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <V2TextLink href={`/games/${report.gameId}`} className="text-base font-semibold">
                      {report.gameTitle}
                    </V2TextLink>
                    <Chip variant="soft" color="warning">
                      {report.category}
                    </Chip>
                    <Chip variant="secondary">{report.status}</Chip>
                    <Chip variant="soft" color={report.gameVisibility === 'public' ? 'success' : 'accent'}>
                      {report.gameVisibility}
                    </Chip>
                  </div>
                  <time dateTime={report.createdAt} className="font-mono text-xs text-muted">
                    {new Date(report.createdAt).toLocaleString()}
                  </time>
                </div>

                <p className="text-sm leading-relaxed rounded-[18px] border border-border p-3.5">
                  {report.details}
                </p>

                <p className="font-mono text-xs text-muted">
                  Reported by {report.reporterName}
                  {report.reviewerName ? ` · Reviewed by ${report.reviewerName}` : ''}
                </p>

                <TextField>
                  <Label>Resolution note</Label>
                  <TextArea
                    rows={2}
                    maxLength={500}
                    placeholder="Document action taken (required if unpublishing)…"
                    value={notes[report.id] ?? report.resolutionNote ?? ''}
                    onChange={(e) => setNotes((prev) => ({ ...prev, [report.id]: e.target.value }))}
                  />
                </TextField>

                <div className="flex flex-wrap items-center gap-2">
                  {report.status === 'open' && (
                    <Button
                      size="sm"
                      variant="secondary"
                      isDisabled={busyId !== null}
                      onPress={() => void updateReport(report, 'reviewing')}
                    >
                      Start review
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="primary"
                    isPending={busyId === report.id}
                    isDisabled={busyId !== null}
                    onPress={() => void updateReport(report, 'resolved', false)}
                  >
                    Resolve
                  </Button>
                  {report.gameVisibility === 'public' && (
                    <Button
                      size="sm"
                      variant="outline"
                      isDisabled={busyId !== null}
                      onPress={() => void updateReport(report, 'resolved', true)}
                    >
                      Resolve & unpublish game
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    isDisabled={busyId !== null}
                    onPress={() => void updateReport(report, 'dismissed')}
                  >
                    Dismiss
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card.Content>
    </Card>
  );
}
