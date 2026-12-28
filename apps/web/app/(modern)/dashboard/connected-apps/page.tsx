import {notFound} from 'next/navigation';
import {Alert, Card} from '@heroui/react';
import {currentSubject} from '@/lib/auth/server';
import {delegationConfig} from '@/server/mcp-delegation-contract';
import ConnectedApps from '@/components/auth/ConnectedApps';
import {V2ActionLink} from '@/components/v2/V2RouteControls';

export const dynamic = 'force-dynamic';
export const metadata = {title: 'Connected apps · Slopboy'};

export default async function ConnectedAppsPage() {
  if (!delegationConfig(process.env)) notFound();
  const actor = await currentSubject();
  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-10 sm:py-12 flex flex-col gap-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between border-b border-separator pb-5">
        <div className="space-y-1">
          <p className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-accent">
            Slopboy · AI Integrations
          </p>
          <h1 className="text-3xl sm:text-4xl font-normal tracking-tight">Connected apps</h1>
          <p className="text-sm text-muted">
            Approve, deny, or revoke external AI assistants that request permission to save private game drafts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <V2ActionLink href="/dashboard" variant="secondary" size="sm">
            ← Back to dashboard
          </V2ActionLink>
          <V2ActionLink href="/ai" variant="outline" size="sm">
            AI setup guide ↗
          </V2ActionLink>
        </div>
      </header>

      {!actor ? (
        <Card>
          <Card.Content className="p-6 flex flex-col gap-3">
            <p className="text-sm text-muted">
              Sign in with your account to review and manage connected AI assistants.
            </p>
            <div>
              <V2ActionLink href="/auth/sign-in" variant="primary" size="sm">
                Sign in
              </V2ActionLink>
            </div>
          </Card.Content>
        </Card>
      ) : !actor.emailVerified ? (
        <Alert status="warning">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>Email verification required</Alert.Title>
            <Alert.Description>Verify your email address before granting AI draft permissions.</Alert.Description>
          </Alert.Content>
        </Alert>
      ) : (
        <ConnectedApps />
      )}
    </main>
  );
}
