'use client';

import {useCallback, useEffect, useState} from 'react';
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
import {PRIVATE_SOURCE_LIMIT} from '@slopboy/cartridge/private-source-template';
import {
  existingGameSourceRequest,
  getTabSubmissionSeed,
  rotateTabSubmissionSeed,
  scopedSubmissionId,
  sourceByteLength,
  type SourceLanguage,
} from '../../lib/ai/source-import';

import {compareSourceLines} from '../../lib/ai/source-version-comparison';

type RevisionSummary = {
  id: string;
  language: string;
  checksum: string | null;
  createdAt: string;
  validated: boolean;
};
type RevisionSource = RevisionSummary & {source: string};

const errorMessage: Record<string, string> = {
  UNAUTHENTICATED: 'Sign in again to see your private revisions.',
  FORBIDDEN: 'A verified Slopboy account is required.',
  NOT_FOUND: 'This private game or revision is not available to your account.',
  DATABASE_UNAVAILABLE: 'Private history is not available on this environment yet.',
  PRIVATE_STORAGE_UNAVAILABLE: 'Source storage is not ready yet.',
  SOURCE_QUOTA: 'You reached the private source storage or hourly save limit.',
  REJECTED_BY_VALIDATION: 'Your edited code did not pass source checks.',
};

export default function SourceHistory({gameId}: {gameId: string}) {
  const [revisions, setRevisions] = useState<RevisionSummary[]>([]);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<RevisionSource | null>(null);
  const [compareFrom, setCompareFrom] = useState('');
  const [compareTo, setCompareTo] = useState('');
  const [changes, setChanges] = useState<ReturnType<typeof compareSourceLines>>();
  const [compareNotice, setCompareNotice] = useState('');
  const [source, setSource] = useState('');
  const [language, setLanguage] = useState<SourceLanguage>('typescript');
  const [notice, setNotice] = useState('');
  const [diagnostics, setDiagnostics] = useState<
    {message: string; line?: number; column?: number}[]
  >([]);
  const sourceBytes = sourceByteLength(source);
  const oversized = sourceBytes > PRIVATE_SOURCE_LIMIT;
  const endpoint = `/api/manage/games/${encodeURIComponent(gameId)}/source-history`;

  const refresh = useCallback(
    async (signal?: AbortSignal, before?: string): Promise<boolean> => {
      try {
        const pageUrl = before ? `${endpoint}?before=${encodeURIComponent(before)}` : endpoint;
        const response = await fetch(pageUrl, {cache: 'no-store', signal});
        const data = (await response.json()) as {
          error?: string;
          revisions?: RevisionSummary[];
          nextBefore?: string | null;
        };
        if (signal?.aborted) return false;
        if (!response.ok || !Array.isArray(data.revisions)) {
          setNotice(errorMessage[data.error ?? ''] ?? 'Could not load your private versions.');
          return false;
        }
        const page = data.revisions;
        setRevisions((current) => (before ? [...current, ...page] : page));
        setNextBefore(data.nextBefore ?? null);
        return true;
      } catch {
        if (!signal?.aborted) setNotice('History could not be loaded. Try again later.');
        return false;
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [endpoint],
  );

  useEffect(() => {
    const controller = new AbortController();
    // Defer the async state transition until after the effect's setup phase.
    const timer = window.setTimeout(() => {
      void refresh(controller.signal);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [refresh]);

  async function loadOlderVersions() {
    if (!nextBefore || busy) return;
    setNotice('');
    setBusy(true);
    try {
      await refresh(undefined, nextBefore);
    } finally {
      setBusy(false);
    }
  }

  async function readRevision(revisionId: string): Promise<RevisionSource> {
    const response = await fetch(`${endpoint}?revision=${encodeURIComponent(revisionId)}`, {
      cache: 'no-store',
    });
    const data = (await response.json()) as {error?: string; revision?: RevisionSource};
    if (
      !response.ok ||
      data.revision?.id !== revisionId ||
      typeof data.revision.source !== 'string' ||
      !['typescript', 'javascript'].includes(data.revision.language)
    ) {
      throw Error(data.error ?? 'INVALID_REVISION');
    }
    return data.revision;
  }

  async function compareVersions() {
    if (busy || !compareFrom || !compareTo || compareFrom === compareTo) return;
    setBusy(true);
    setCompareNotice('');
    setChanges(undefined);
    try {
      const [before, after] = await Promise.all([
        readRevision(compareFrom),
        readRevision(compareTo),
      ]);
      setChanges(compareSourceLines(before.source, after.source));
    } catch (error) {
      setCompareNotice(
        (error instanceof Error && errorMessage[error.message]) ||
          'Could not compare these versions. Try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function loadRevision(revisionId: string) {
    if (busy) return;
    setBusy(true);
    setNotice('');
    setDiagnostics([]);
    try {
      const revision = await readRevision(revisionId);
      setSelected(revision);
      setSource(revision.source);
      setLanguage(revision.language as SourceLanguage);
      setNotice(
        revision.validated
          ? 'Version loaded as editable text. Saving creates a new revision, not an overwrite.'
          : 'Legacy unvalidated source loaded. It must pass current checks before another save.',
      );
    } catch (error) {
      setNotice(
        error instanceof Error
          ? errorMessage[error.message] ?? 'Could not load the selected version. Try again.'
          : 'Could not load the selected version. Try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function saveAsNewVersion() {
    if (busy || oversized || !selected || !source.trim()) return;
    setBusy(true);
    setNotice('');
    setDiagnostics([]);
    try {
      const unchangedPayload = JSON.stringify(
        existingGameSourceRequest(language, source, 'save'),
      );
      const submission = await scopedSubmissionId(
        getTabSubmissionSeed(),
        `game:${gameId}`,
        unchangedPayload,
      );
      const request = existingGameSourceRequest(language, source, 'save', submission);
      const response = await fetch(`/api/manage/games/${encodeURIComponent(gameId)}/source`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(request),
      });
      const data = (await response.json()) as {
        error?: string;
        diagnostics?: typeof diagnostics;
        revisionId?: string;
      };
      if (response.status === 422) {
        setDiagnostics(Array.isArray(data.diagnostics) ? data.diagnostics : []);
        setNotice('Source checks rejected this version. Make changes and try again.');
      } else if (!response.ok) {
        setNotice(errorMessage[data.error ?? ''] ?? 'Unable to save a new version. Try again.');
      } else if (data.revisionId) {
        const id = data.revisionId;
        rotateTabSubmissionSeed();
        const refreshed = await refresh();
        setNotice(
          refreshed
            ? `Saved a new private source revision: ${id}`
            : `Save confirmed (${id}), but the history list could not be refreshed.`,
        );
        setSelected(null);
        setSource('');
      } else {
        setNotice('The save response was incomplete. Check history before retrying.');
      }
    } catch {
      setNotice('The save could not be confirmed. Retrying the same code reuses its submission ID.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <Alert status="warning">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>Source only · Preview disabled</Alert.Title>
          <Alert.Description>
            Your revisions are private source text. None of them can be built, run, shared or
            published here yet.
          </Alert.Description>
        </Alert.Content>
      </Alert>

      {notice && (
        <Alert status="default">
          <Alert.Indicator />
          <Alert.Content>
            <p role="status" className="text-sm">
              {notice}
            </p>
          </Alert.Content>
        </Alert>
      )}

      <Card className="border border-border p-6">
        <Card.Header className="pb-4">
          <Card.Title className="text-xl font-normal tracking-tight">Stored versions</Card.Title>
          <Card.Description>
            Newest first · each save keeps the earlier version unchanged
          </Card.Description>
        </Card.Header>
        <Card.Content>
          {loading ? (
            <div role="status" className="flex items-center gap-3 py-4 text-sm text-muted">
              <Spinner size="sm" />
              <span>Loading private versions…</span>
            </div>
          ) : revisions.length === 0 ? (
            <p className="py-2 text-sm text-muted">
              No source versions available for this private game.
            </p>
          ) : (
            <ol className="divide-y divide-border">
              {revisions.map((revision, index) => (
                <li key={revision.id} className="py-4 first:pt-1 last:pb-1">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        {index === 0 && (
                          <Chip size="sm" color="accent" variant="soft">
                            Latest
                          </Chip>
                        )}
                        <Chip size="sm" variant="soft">
                          {revision.language}
                        </Chip>
                        <Chip
                          size="sm"
                          color={revision.validated ? 'success' : 'warning'}
                          variant="soft"
                        >
                          {revision.validated ? 'Source-checked' : 'Legacy unvalidated'}
                        </Chip>
                      </div>
                      <p className="break-all font-mono text-xs text-muted">
                        Revision {revision.id} · {revision.createdAt}
                      </p>
                      {revision.checksum && (
                        <p className="break-all font-mono text-[11px] text-muted">
                          SHA-256 {revision.checksum}
                        </p>
                      )}
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      isDisabled={busy}
                      onPress={() => void loadRevision(revision.id)}
                    >
                      Load into editor
                    </Button>
                  </div>
                </li>
              ))}
            </ol>
          )}
          {nextBefore && (
            <div className="mt-4 border-t border-border pt-4">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                isDisabled={busy}
                onPress={() => void loadOlderVersions()}
              >
                Load older versions
              </Button>
            </div>
          )}
        </Card.Content>
      </Card>

      {revisions.length >= 2 && (
        <Card className="border border-border p-6">
          <Card.Header className="pb-4">
            <Card.Title className="text-xl font-normal tracking-tight">Compare versions</Card.Title>
            <Card.Description>
              Pick two saved revisions to inspect line-by-line additions and removals.
            </Card.Description>
          </Card.Header>
          <Card.Content className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              {[
                {label: 'From version', value: compareFrom, set: setCompareFrom},
                {label: 'To version', value: compareTo, set: setCompareTo},
              ].map(({label, value, set}) => (
                <Select
                  key={label}
                  fullWidth
                  value={value || null}
                  isDisabled={busy}
                  onChange={(key) => {
                    set(typeof key === 'string' ? key : '');
                    setChanges(undefined);
                    setCompareNotice('');
                  }}
                >
                  <Label>{label}</Label>
                  <Select.Trigger>
                    <Select.Value />
                    <Select.Indicator />
                  </Select.Trigger>
                  <Select.Popover>
                    <ListBox>
                      {revisions.map((revision) => (
                        <ListBox.Item key={revision.id} id={revision.id}>
                          {revision.createdAt} · {revision.id.slice(0, 8)}
                        </ListBox.Item>
                      ))}
                    </ListBox>
                  </Select.Popover>
                </Select>
              ))}
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              isDisabled={busy || !compareFrom || !compareTo || compareFrom === compareTo}
              onPress={() => void compareVersions()}
            >
              Compare versions
            </Button>
            {compareNotice && (
              <Alert status="warning">
                <Alert.Indicator />
                <Alert.Content>
                  <p role="status" className="text-sm">
                    {compareNotice}
                  </p>
                </Alert.Content>
              </Alert>
            )}
            {changes === null && (
              <p role="status" className="text-sm text-muted">
                These versions have too many changes to display together.
              </p>
            )}
            {changes?.length === 0 && (
              <p role="status" className="text-sm text-muted">
                No line changes.
              </p>
            )}
            {!!changes?.length && (
              <ul
                aria-label="Source changes"
                className="max-h-96 divide-y divide-border overflow-auto rounded-xl border border-border text-xs"
              >
                {changes.map((change) => (
                  <li
                    key={`${change.kind}-${change.line}`}
                    className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 px-3 py-2"
                  >
                    <span className="flex items-center gap-1.5 font-mono">
                      <Chip
                        size="sm"
                        color={change.kind === 'added' ? 'success' : 'danger'}
                        variant="soft"
                      >
                        {change.kind === 'added' ? 'Added' : 'Removed'} {change.line}
                      </Chip>
                    </span>
                    <code className="whitespace-pre-wrap break-all font-mono">{change.text}</code>
                  </li>
                ))}
              </ul>
            )}
          </Card.Content>
        </Card>
      )}

      {selected && (
        <Card className="border border-border p-6">
          <Card.Header className="pb-4">
            <Card.Title className="text-xl font-normal tracking-tight">
              Save as a new version
            </Card.Title>
            <Card.Description>
              Editing a copy of <span className="font-mono">{selected.id}</span>. The original is
              never overwritten.
            </Card.Description>
          </Card.Header>
          <Card.Content>
            <div className="space-y-4">
              <Select
                fullWidth
                isDisabled={busy}
                value={language}
                onChange={(value) => {
                  if (value === 'typescript' || value === 'javascript') {
                    setLanguage(value);
                    setDiagnostics([]);
                  }
                }}
              >
                <Label>Language</Label>
                <Select.Trigger>
                  <Select.Value />
                  <Select.Indicator />
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    <ListBox.Item id="typescript" textValue="TypeScript">
                      TypeScript
                    </ListBox.Item>
                    <ListBox.Item id="javascript" textValue="JavaScript">
                      JavaScript
                    </ListBox.Item>
                  </ListBox>
                </Select.Popover>
              </Select>
              <TextField isRequired isDisabled={busy}>
                <Label>Editable source text</Label>
                <TextArea
                  className="font-mono text-xs"
                  rows={15}
                  spellCheck={false}
                  autoCapitalize="none"
                  autoCorrect="off"
                  value={source}
                  onChange={(event) => {
                    setSource(event.target.value);
                    setDiagnostics([]);
                    setNotice('');
                  }}
                />
              </TextField>
              <p className="font-mono text-xs text-muted">
                {sourceBytes.toLocaleString()} / {PRIVATE_SOURCE_LIMIT.toLocaleString()} UTF-8 bytes
              </p>
              {oversized && (
                <Alert status="danger">
                  <Alert.Indicator />
                  <Alert.Content>
                    <Alert.Title>Source is too large to save</Alert.Title>
                    <Alert.Description>
                      {sourceBytes.toLocaleString()} UTF-8 bytes; the limit is{' '}
                      {PRIVATE_SOURCE_LIMIT.toLocaleString()}. The text has not been cut off.
                      Shorten it to save a new version.
                    </Alert.Description>
                  </Alert.Content>
                </Alert>
              )}
              {diagnostics.length > 0 && (
                <Alert status="danger">
                  <Alert.Indicator />
                  <Alert.Content>
                    <Alert.Title>Source checks found issues</Alert.Title>
                    <ul className="mt-1 list-disc space-y-1 pl-4 text-xs">
                      {diagnostics.map((item, index) => (
                        <li key={index}>
                          {item.line
                            ? `Line ${item.line}${item.column ? `:${item.column}` : ''}: `
                            : ''}
                          {item.message}
                        </li>
                      ))}
                    </ul>
                  </Alert.Content>
                </Alert>
              )}
              <div className="flex flex-wrap gap-3">
                <Button
                  type="button"
                  variant="primary"
                  isDisabled={busy || oversized || !source.trim()}
                  onPress={() => void saveAsNewVersion()}
                >
                  Save as a new version
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  isDisabled={busy}
                  onPress={() => {
                    setSelected(null);
                    setSource('');
                    setNotice('');
                  }}
                >
                  Cancel
                </Button>
              </div>
            </div>
          </Card.Content>
        </Card>
      )}
    </div>
  );
}
