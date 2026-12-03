import {notFound} from 'next/navigation';
import Link from 'next/link';
import {currentSubject} from '@/lib/auth/server';
import {delegationOrigin} from '@/server/mcp-delegation-contract';
import ConnectedApps from '@/components/auth/ConnectedApps';

export const dynamic='force-dynamic';
export const metadata={title:'Connected apps · Slopboy'};

export default async function ConnectedAppsPage(){
  if(!delegationOrigin(process.env))notFound();
  const actor=await currentSubject();
  return <main className="mx-auto w-full max-w-3xl space-y-6 px-4 py-10 sm:px-8">
    <Link href="/dashboard" className="text-sm underline">Back to dashboard</Link>
    <h1 className="text-3xl font-semibold">Connected apps</h1>
    <p className="text-muted">Review and revoke permission to create private game drafts. Development environment only.</p>
    {!actor?<p><Link className="underline" href="/auth/sign-in">Sign in</Link> with your development account, then return to this page.</p>:
      !actor.emailVerified?<p>Verify your email before granting access.</p>:<ConnectedApps/>}
  </main>;
}
