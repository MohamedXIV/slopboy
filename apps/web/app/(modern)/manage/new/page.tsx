import {redirect} from 'next/navigation';
import PrivateSourceForm from '../../../../components/auth/PrivateSourceForm';
import {V2ActionLink} from '../../../../components/v2/V2RouteControls';
import {currentSubject} from '../../../../lib/auth/server';

export const dynamic = 'force-dynamic';
export default async function NewGame() {
  const actor = await currentSubject();
  if (!actor?.emailVerified) redirect('/dashboard');
  return <main className="mx-auto w-full max-w-3xl px-4 py-12 flex flex-col gap-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="font-mono text-[11px] font-bold tracking-[0.14em] uppercase text-accent">Creator · New Private Draft</p>
      <V2ActionLink href="/dashboard" variant="secondary" size="sm">Back to Dashboard</V2ActionLink>
    </div>
    <PrivateSourceForm/>
  </main>;
}
