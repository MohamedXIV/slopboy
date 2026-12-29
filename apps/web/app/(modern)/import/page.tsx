import ImportGameForm from '../../../components/ai/ImportGameForm';
import {V2ActionLink} from '../../../components/v2/V2RouteControls';
import {
  CartridgeIcon,
  CodeBracketIcon,
  PlayIcon,
  SparklesIcon,
} from '../../../components/auth/DashboardIcons';
import '../../../components/auth/dashboard-studio.css';

export const metadata = {title: 'Import a game from AI · Slopboy'};

export default function ImportGamePage() {
  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:py-10 flex flex-col gap-7">
      <header className="sb-studio-hero p-6 sm:p-8 flex flex-col gap-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-2">
            <p className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold tracking-[0.14em] uppercase text-accent">
              <SparklesIcon /> AI → Slopboy Import Dock
            </p>
            <h1 className="text-3xl sm:text-4xl font-medium tracking-tight">
              Bring your game to Slopboy
            </h1>
            <p className="text-sm sm:text-base text-muted leading-relaxed max-w-2xl">
              Got a game from ChatGPT, Claude, or Gemini? Copy its single{' '}
              <code className="font-mono text-xs px-1.5 py-0.5 rounded bg-[var(--surface-secondary)] border border-border">
                src/game.ts
              </code>{' '}
              or{' '}
              <code className="font-mono text-xs px-1.5 py-0.5 rounded bg-[var(--surface-secondary)] border border-border">
                src/game.js
              </code>{' '}
              module and drop it below. No GitHub account needed.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <V2ActionLink href="/ai" variant="secondary" size="sm">
              <span className="inline-flex items-center gap-1.5">
                <SparklesIcon /> AI Guide
              </span>
            </V2ActionLink>
            <V2ActionLink href="/dashboard" variant="outline" size="sm">
              <span className="inline-flex items-center gap-1.5">
                <CartridgeIcon /> Studio
              </span>
            </V2ActionLink>
          </div>
        </div>

        {/* Visual 3-Step Import Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-3 border-t border-separator text-xs">
          <div className="flex items-center gap-2.5 rounded-[var(--radius)] border border-border bg-[var(--surface-secondary)] px-3 py-2.5">
            <span className="sb-step-icon-badge shrink-0">
              <SparklesIcon />
            </span>
            <div>
              <p className="font-medium">1. Copy from AI</p>
              <p className="text-muted">Use the pinned KAPLAY template</p>
            </div>
          </div>
          <div className="flex items-center gap-2.5 rounded-[var(--radius)] border border-border bg-[var(--surface-secondary)] px-3 py-2.5">
            <span className="sb-step-icon-badge shrink-0">
              <CodeBracketIcon />
            </span>
            <div>
              <p className="font-medium">2. Paste &amp; Check</p>
              <p className="text-muted">Instant syntax &amp; safety check</p>
            </div>
          </div>
          <div className="flex items-center gap-2.5 rounded-[var(--radius)] border border-border bg-[var(--surface-secondary)] px-3 py-2.5">
            <span className="sb-step-icon-badge shrink-0">
              <PlayIcon />
            </span>
            <div>
              <p className="font-medium">3. Save &amp; Boot</p>
              <p className="text-muted">Private draft &amp; handheld preview</p>
            </div>
          </div>
        </div>
      </header>

      <ImportGameForm />
    </main>
  );
}
