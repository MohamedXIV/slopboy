import type {Metadata} from 'next';
import AIGameBuilder from '../../../components/ai/AIGameBuilder';
import {V2ActionLink,V2TextLink} from '../../../components/v2/V2RouteControls';
import {
  CartridgeIcon,
  CodeBracketIcon,
  GamepadIcon,
  SparklesIcon,
} from '../../../components/auth/DashboardIcons';
import '../../../components/auth/dashboard-studio.css';
import './ai.css';

export const metadata: Metadata = {
  title: 'Make a game with AI · Slopboy',
  description: 'Tell ChatGPT or Claude your Slopboy game idea. No genre knowledge or connector required.',
};

export default function AIGamePage() {
  return (
    <main className="sb-ai-page">
      <div className="sb-ai-layout">
        <nav className="mb-8 flex flex-wrap items-center justify-between gap-3" aria-label="AI builder navigation">
          <V2ActionLink href="/library" variant="secondary" size="sm">
            <span className="inline-flex items-center gap-1.5">
              <GamepadIcon /> ← Library
            </span>
          </V2ActionLink>
          <div className="flex flex-wrap items-center gap-2">
            <V2ActionLink href="/import" variant="outline" size="sm">
              <span className="inline-flex items-center gap-1.5">
                <CodeBracketIcon /> Paste code
              </span>
            </V2ActionLink>
            <V2ActionLink href="/dashboard" variant="secondary" size="sm">
              <span className="inline-flex items-center gap-1.5">
                <CartridgeIcon /> My Studio
              </span>
            </V2ActionLink>
          </div>
        </nav>

        <div className="sb-ai-heading">
          <span className="sb-ai-kicker inline-flex items-center gap-1.5">
            <SparklesIcon /> SLOPBOY HANDHELD FAMILY / GAME IDEAS WELCOME
          </span>
          <h1>
            Got a game idea?
            <br />
            <em>Let&apos;s make it real.</em>
          </h1>
          <p>
            No game-dev experience needed. Describe the game you wish existed, and take the idea to your favorite AI assistant.
          </p>
        </div>

        <AIGameBuilder />

        <section className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-14 pt-9 border-t border-separator" aria-label="How it works">
          <article className="sb-workshop-step">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="sb-step-icon-badge">
                  <SparklesIcon />
                </span>
                <span className="font-mono text-[11px] font-semibold text-muted">01 / IMAGINE</span>
              </div>
              <h2 className="text-base font-medium">Just tell the story.</h2>
              <p className="text-xs sm:text-sm text-muted leading-relaxed">
                A character, a strange mechanic, or something you want to play with friends. Picking a Genre is optional.
              </p>
            </div>
            <V2TextLink href="/library" className="text-xs font-medium">
              Browse playable inspiration →
            </V2TextLink>
          </article>

          <article className="sb-workshop-step">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="sb-step-icon-badge">
                  <CodeBracketIcon />
                </span>
                <span className="font-mono text-[11px] font-semibold text-muted">02 / BUILD</span>
              </div>
              <h2 className="text-base font-medium">AI gets the rules.</h2>
              <p className="text-xs sm:text-sm text-muted leading-relaxed">
                The prompt points ChatGPT, Claude, or Gemini to Slopboy&apos;s real device specs, pinned game template, and safety limits.
              </p>
            </div>
            <V2TextLink href="/import" className="text-xs font-medium">
              Ready to paste your code →
            </V2TextLink>
          </article>

          <article className="sb-workshop-step">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="sb-step-icon-badge">
                  <GamepadIcon />
                </span>
                <span className="font-mono text-[11px] font-semibold text-muted">03 / KEEP IT YOURS</span>
              </div>
              <h2 className="text-base font-medium">Share when it&apos;s ready.</h2>
              <p className="text-xs sm:text-sm text-muted leading-relaxed">
                Generated code is not automatically uploaded or playable. Private draft, safe preview, and friend sharing have separate gates.
              </p>
            </div>
            <V2TextLink href="/dashboard" className="text-xs font-medium">
              Open your Creator Studio →
            </V2TextLink>
          </article>
        </section>
      </div>
    </main>
  );
}
