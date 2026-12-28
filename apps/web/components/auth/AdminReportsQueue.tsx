'use client';

import {useCallback, useEffect, useMemo, useState} from 'react';
import {Alert, Button, Card, Chip, Input, Label, Spinner, TextArea, TextField} from '@heroui/react';
import {V2TextLink} from '../v2/V2RouteControls';
import type {ReportStatus} from '../../server/community-contracts';
import {
  filterAdminReports,
  formatAdminTimestamp,
  REPORT_RESOLUTION_PRESETS,
  reportCategoryTone,
  type AdminReportSummary,
} from '../../lib/admin-moderation-ui';

const REPORT_FILTERS: readonly {id: 'all' | ReportStatus; label: string}[] = [
  {id: 'open', label: 'Open'},
  {id: 'reviewing', label: 'Reviewing'},
  {id: 'resolved', label: 'Resolved'},
  {id: 'dismissed', label: 'Dismissed'},
  {id: 'all', label: 'All'},
];

export default function AdminReportsQueue({onMutated}: {onMutated?: () => void}) {
  const [filter, setFilter] = useState<'all' | ReportStatus>('open');
  const [searchQuery, setSearchQuery] = useState('');
  const [reports, setReports] = useState<AdminReportSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [confirmUnpublishId, setConfirmUnpublishId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{kind: 'success' | 'danger'; text: string} | null>(null);

  const loadReports = useCallback(async (statusFilter: string) => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/admin/reports?status=${encodeURIComponent(statusFilter)}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!res.ok) throw Error('Reports inbox unavailable or access denied.');
      const data = (await res.json()) as {reports: AdminReportSummary[]};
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

  const visibleReports = useMemo(
    () => filterAdminReports(reports, searchQuery),
    [reports, searchQuery],
  );

  async function updateReport(
    report: AdminReportSummary,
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
    setConfirmUnpublishId(null);
    try {
      const res = await fetch(`/api/admin/reports/${encodeURIComponent(report.id)}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          status,
          resolutionNote: resolutionNote || null,
          unpublishGame,
        }),
      });
      if (!res.ok) {
        setFeedback({kind: 'danger', text: 'Unable to update report status.'});
        return;
      }
      setFeedback({
        kind: 'success',
        text: unpublishGame
          ? `Report resolved and "${report.gameTitle}" was removed from public discovery.`
          : `Report marked as ${status}.`,
      });
      await loadReports(filter);
      onMutated?.();
    } catch {
      setFeedback({kind: 'danger', text: 'Network error while updating report.'});
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Card>
      <Card.Header className="p-6 pb-4 border-b border-separator flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <Card.Title className="text-xl font-normal">Player Reports</Card.Title>
            <Card.Description>
              Triage community safety, copyright, and broken-cartridge reports with audited outcomes.
            </Card.Description>
          </div>
          <Button
            size="sm"
            variant="secondary"
            isPending={loading}
            onPress={() => void loadReports(filter)}
          >
            Refresh
          </Button>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Report status filter">
            {REPORT_FILTERS.map((item) => (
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
            <TextField aria-label="Search reports">
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search game, reporter, details…"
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
            <span className="text-sm text-muted">Loading player reports…</span>
          </div>
        ) : error ? (
          <Alert status="warning">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Description>{error}</Alert.Description>
            </Alert.Content>
          </Alert>
        ) : visibleReports.length === 0 ? (
          <div className="rounded-[var(--radius)] border border-dashed border-border bg-[var(--surface-secondary)] p-8 text-center">
            <p className="text-sm text-muted">No reports match this status filter.</p>
          </div>
        ) : (
          <ul className="flex flex-col gap-4">
            {visibleReports.map((report) => {
              const awaitingUnpublishConfirm = confirmUnpublishId === report.id;
              return (
                <li
                  key={report.id}
                  className="rounded-[var(--radius)] border border-border bg-[var(--surface-secondary)] p-4 sm:p-5 flex flex-col gap-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <V2TextLink href={`/games/${report.gameId}`} className="text-base font-semibold">
                        {report.gameTitle}
                      </V2TextLink>
                      <Chip variant="soft" color={reportCategoryTone(report.category)}>
                        {report.category}
                      </Chip>
                      <Chip variant="secondary">{report.status}</Chip>
                      <Chip
                        variant="soft"
                        color={report.gameVisibility === 'public' ? 'success' : 'accent'}
                      >
                        {report.gameVisibility}
                      </Chip>
                    </div>
                    <time dateTime={report.createdAt} className="font-mono text-xs text-muted">
                      {formatAdminTimestamp(report.createdAt)}
                    </time>
                  </div>

                  <p className="text-sm leading-relaxed rounded-[var(--field-radius)] border border-border bg-[var(--surface)] p-3.5">
                    {report.details}
                  </p>

                  <p className="font-mono text-xs text-muted">
                    Reported by {report.reporterName}
                    {report.reviewerName ? ` · Reviewed by ${report.reviewerName}` : ''}
                  </p>

                  <div className="flex flex-col gap-2">
                    <TextField>
                      <Label>Resolution note</Label>
                      <TextArea
                        rows={2}
                        maxLength={500}
                        placeholder="Document action taken (required if unpublishing)…"
                        value={notes[report.id] ?? report.resolutionNote ?? ''}
                        onChange={(e) => setNotes((prev) => ({...prev, [report.id]: e.target.value}))}
                      />
                    </TextField>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {REPORT_RESOLUTION_PRESETS.map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => setNotes((prev) => ({...prev, [report.id]: preset.text}))}
                          className="rounded-full border border-border bg-[var(--surface)] px-2.5 py-1 text-[11px] text-muted transition-colors hover:border-[var(--accent)] hover:text-[var(--foreground)]"
                        >
                          + {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-separator">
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
                      <Button
                        size="sm"
                        variant="ghost"
                        isDisabled={busyId !== null}
                        onPress={() => void updateReport(report, 'dismissed')}
                      >
                        Dismiss
                      </Button>
                    </div>

                    {report.gameVisibility === 'public' && (
                      <div className="flex flex-wrap items-center gap-2">
                        {awaitingUnpublishConfirm ? (
                          <>
                            <Button
                              size="sm"
                              variant="primary"
                              isPending={busyId === report.id}
                              isDisabled={busyId !== null}
                              onPress={() => void updateReport(report, 'resolved', true)}
                            >
                              Confirm resolve &amp; unpublish
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              isDisabled={busyId !== null}
                              onPress={() => setConfirmUnpublishId(null)}
                            >
                              Cancel
                            </Button>
                          </>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            isDisabled={busyId !== null}
                            onPress={() => setConfirmUnpublishId(report.id)}
                          >
                            Resolve &amp; unpublish game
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
