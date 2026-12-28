'use client';

import {useCallback, useEffect, useState} from 'react';
import {Alert, Button, Card, Chip, Spinner} from '@heroui/react';
import type {
  DelegationAction,
  DelegationDashboard,
  DelegationEntry,
} from '../../server/mcp-delegation-contract';
import {formatIntegrationClientLabel} from '../../lib/dashboard-status';

const endpoint = '/api/account/connected-apps';

function EntryMetadata({entry}: {entry: DelegationEntry}) {
  return (
    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-[var(--field-radius)] border border-border bg-[var(--surface)] p-3.5 text-xs">
      <div className="min-w-0">
        <dt className="font-mono uppercase tracking-[0.08em] text-muted">OAuth client ID</dt>
        <dd className="mt-0.5 font-mono break-all">{entry.clientId}</dd>
      </div>
      <div className="min-w-0">
        <dt className="font-mono uppercase tracking-[0.08em] text-muted">Expires</dt>
        <dd className="mt-0.5">{new Date(entry.expiresAt).toLocaleString()}</dd>
      </div>
      <div className="min-w-0">
        <dt className="font-mono uppercase tracking-[0.08em] text-muted">Issuer</dt>
        <dd className="mt-0.5 font-mono break-all text-muted">{entry.issuer}</dd>
      </div>
      <div className="min-w-0">
        <dt className="font-mono uppercase tracking-[0.08em] text-muted">Resource</dt>
        <dd className="mt-0.5 font-mono break-all text-muted">{entry.resource}</dd>
      </div>
    </dl>
  );
}

export default function ConnectedApps() {
  const [data, setData] = useState<DelegationDashboard | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const response = await fetch(endpoint, {cache: 'no-store', credentials: 'same-origin'});
      if (!response.ok) throw Error();
      const next = (await response.json()) as DelegationDashboard;
      if (!Array.isArray(next.pending) || !Array.isArray(next.grants)) throw Error();
      setData(next);
      setError('');
    } catch {
      setData(null);
      setError('Could not load permissions. Sign in again or refresh.');
    } finally {
      if (isManual) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch(endpoint, {cache: 'no-store', credentials: 'same-origin', signal: controller.signal})
      .then(async (response) => {
        if (!response.ok) throw Error();
        const next = (await response.json()) as DelegationDashboard;
        if (!Array.isArray(next.pending) || !Array.isArray(next.grants)) throw Error();
        if (!controller.signal.aborted) {
          setData(next);
          setError('');
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setData(null);
          setError('Could not load permissions. Sign in again or refresh.');
        }
      });
    return () => controller.abort();
  }, []);

  async function act(action: DelegationAction, targetId: string) {
    if (busyId) return;
    setBusyId(targetId);
    setError('');
    setNotice('');
    try {
      const result = await fetch(endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Slopboy-Intent': 'mcp-delegation',
        },
        body: JSON.stringify(action),
      });
      if (!result.ok) throw Error();
      const response = (await result.json()) as {outcome?: string};
      if (!response.outcome || !['approved', 'denied', 'revoked'].includes(response.outcome)) {
        throw Error();
      }
      setNotice(`Permission ${response.outcome}.`);
    } catch {
      setNotice('');
      setError('Could not update permission. The request may have expired.');
      setBusyId(null);
      return;
    }
    await load(false);
    setBusyId(null);
  }

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Chip variant="soft" color="accent">
            Private drafts only
          </Chip>
          <Chip variant="secondary">No edits to existing games</Chip>
          <Chip variant="secondary">No publication or deletion</Chip>
        </div>
        <Button
          size="sm"
          variant="secondary"
          isPending={refreshing}
          isDisabled={busyId !== null}
          onPress={() => void load(true)}
        >
          Refresh
        </Button>
      </div>

      {notice && (
        <Alert status="success">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Description>
              <span role="status">{notice}</span>
            </Alert.Description>
          </Alert.Content>
        </Alert>
      )}

      {error && (
        <Alert status="danger">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Description>
              <span role="alert">{error}</span>
            </Alert.Description>
          </Alert.Content>
        </Alert>
      )}

      {!data && !error && (
        <Card>
          <Card.Content className="p-6 flex flex-row items-center gap-3">
            <Spinner size="sm" />
            <span role="status" className="text-sm text-muted">
              Loading permissions…
            </span>
          </Card.Content>
        </Card>
      )}

      {data && (
        <>
          <Card>
            <Card.Header className="p-6 pb-3 border-b border-separator flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <Card.Title className="text-xl font-normal">Pending approval requests</Card.Title>
                <Card.Description>
                  Approve only requests you initiated from your own AI assistant session.
                </Card.Description>
              </div>
              <Chip variant="soft" color={data.pending.length > 0 ? 'warning' : 'default'}>
                {data.pending.length} pending
              </Chip>
            </Card.Header>
            <Card.Content className="p-6 flex flex-col gap-4">
              {data.pending.length === 0 ? (
                <p className="text-sm text-muted">No pending permission requests right now.</p>
              ) : (
                data.pending.map((entry) => (
                  <article
                    key={entry.id}
                    className="rounded-[var(--radius)] border border-border bg-[var(--surface-secondary)] p-4 sm:p-5 flex flex-col gap-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-base font-semibold">
                        {formatIntegrationClientLabel(entry.clientId, entry.issuer)}
                      </h3>
                      <Chip variant="soft" color="warning">
                        Awaiting approval · 30 days
                      </Chip>
                    </div>
                    <EntryMetadata entry={entry} />
                    <p className="text-xs text-muted">
                      Allowing grants permission to create private game drafts in your account for 30 days. It never
                      allows editing existing games, public publishing, or deletion.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant="primary"
                        isPending={busyId === entry.id}
                        isDisabled={busyId !== null}
                        onPress={() => void act({action: 'approve', requestId: entry.id}, entry.id)}
                      >
                        Allow private creation
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        isDisabled={busyId !== null}
                        onPress={() => void act({action: 'deny', requestId: entry.id}, entry.id)}
                      >
                        Deny request
                      </Button>
                    </div>
                  </article>
                ))
              )}
            </Card.Content>
          </Card>

          <Card>
            <Card.Header className="p-6 pb-3 border-b border-separator flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <Card.Title className="text-xl font-normal">Active creation permissions</Card.Title>
                <Card.Description>
                  Revoking stops new private draft creation without deleting existing drafts.
                </Card.Description>
              </div>
              <Chip variant="soft" color={data.grants.length > 0 ? 'success' : 'default'}>
                {data.grants.length} active
              </Chip>
            </Card.Header>
            <Card.Content className="p-6 flex flex-col gap-4">
              {data.grants.length === 0 ? (
                <p className="text-sm text-muted">No active creation permissions.</p>
              ) : (
                data.grants.map((entry) => (
                  <article
                    key={entry.id}
                    className="rounded-[var(--radius)] border border-border bg-[var(--surface-secondary)] p-4 sm:p-5 flex flex-col gap-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-base font-semibold">
                        {formatIntegrationClientLabel(entry.clientId, entry.issuer)}
                      </h3>
                      <Chip variant="soft" color="success">
                        Active
                      </Chip>
                    </div>
                    <EntryMetadata entry={entry} />
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="text-xs text-muted">
                        Create private drafts only. Revoking keeps saved drafts intact.
                      </p>
                      <Button
                        size="sm"
                        variant="outline"
                        isPending={busyId === entry.id}
                        isDisabled={busyId !== null}
                        onPress={() => void act({action: 'revoke', grantId: entry.id}, entry.id)}
                      >
                        Revoke permission
                      </Button>
                    </div>
                  </article>
                ))
              )}
            </Card.Content>
          </Card>
        </>
      )}
    </section>
  );
}
