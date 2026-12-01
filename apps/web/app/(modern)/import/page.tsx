import ImportGameForm from '../../../components/ai/ImportGameForm';

export const metadata = {title: 'Import a game from AI · Slopboy'};

export default function ImportGamePage() {
  return <main className="mx-auto w-full max-w-3xl px-4 py-12 flex flex-col gap-8">
    <header className="space-y-3 border-b border-separator pb-6">
      <p className="font-mono text-[11px] font-bold tracking-[0.14em] uppercase text-accent">AI → Slopboy</p>
      <h1 className="text-4xl sm:text-5xl font-normal tracking-tight">Bring your game to Slopboy</h1>
      <p className="text-base text-muted leading-relaxed">
        Got a game from ChatGPT or Claude? Copy its single <code>src/game.ts</code> or{' '}
        <code>src/game.js</code> module, then paste it here. No GitHub account needed.
      </p>
      <p className="text-sm text-muted">
        Use the pinned Slopboy KAPLAY game template in your AI chat.
      </p>
    </header>
    <ImportGameForm/>
  </main>;
}
