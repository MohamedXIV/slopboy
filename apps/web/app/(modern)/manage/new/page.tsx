import {redirect} from 'next/navigation';
import PrivateSourceForm from '../../../../components/auth/PrivateSourceForm';
import {V2ActionLink} from '../../../../components/v2/V2RouteControls';
import {CartridgeIcon, CodeBracketIcon, SparklesIcon} from '../../../../components/auth/DashboardIcons';
import '../../../../components/auth/dashboard-studio.css';
import {currentSubject} from '../../../../lib/auth/server';

export const dynamic = 'force-dynamic';

export default async function NewGame() {
  const actor = await currentSubject();
  if (!actor?.emailVerified) redirect('/dashboard');

  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:py-10 flex flex-col gap-7">
      <header className="sb-studio-hero p-6 sm:p-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1.5">
          <p className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold tracking-[0.14em] uppercase text-accent">
            <CodeBracketIcon /> Slopboy Studio · New Private Cartridge
          </p>
          <h1 className="text-2xl sm:text-3xl font-medium tracking-tight">Create a new cartridge</h1>
          <p className="text-sm text-muted max-w-xl">
            Paste your single-file TypeScript or JavaScript game module to validate it safely and boot an instant sandbox preview.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <V2ActionLink href="/ai" variant="secondary" size="sm">
            <span className="inline-flex items-center gap-1.5">
              <SparklesIcon /> Build with AI
            </span>
          </V2ActionLink>
          <V2ActionLink href="/dashboard" variant="outline" size="sm">
            <span className="inline-flex items-center gap-1.5">
              <CartridgeIcon /> ← Studio
            </span>
          </V2ActionLink>
        </div>
      </header>

      <PrivateSourceForm />
    </main>
  );
}
