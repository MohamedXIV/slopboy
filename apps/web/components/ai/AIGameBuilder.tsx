'use client';

import {useState} from 'react';
import {Alert,Button,Chip,Label,TextArea,TextField} from '@heroui/react';
import {
  buildFullPrompt,
  buildLaunchPrompt,
  buildProviderUrl,
  type ChatProvider,
  type GamePromptOptions,
} from '../../lib/ai/game-prompt.ts';
import {GAME_IMPORT_PATH,getGameGuideMarkdown} from '../../lib/ai/game-guide.ts';
import {ENGINE_REGISTRY} from '../../../../packages/cartridge/src/engine-registry.ts';
import {listV2HardwareProfiles} from '../../../../packages/hardware/src/v2.ts';

const GENRES = [
  ['','No preference — surprise me'],
  ['Arcade','Arcade'],
  ['Puzzle','Puzzle'],
  ['Platformer','Platformer'],
  ['Adventure','Adventure'],
  ['Racing','Racing'],
  ['Strategy','Strategy'],
  ['Other','Something else'],
] as const;

const DIFFICULTIES = [
  ['','Let the AI decide'],
  ['Relaxed','Relaxed'],
  ['Balanced','Balanced'],
  ['Challenging','Challenging'],
] as const;

export default function AIGameBuilder() {
  const [idea, setIdea] = useState('');
  const [genre, setGenre] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [status, setStatus] = useState('');

  const options: GamePromptOptions = {idea, genre, difficulty};
  const ready = Boolean(idea.trim());

  function openIn(provider: ChatProvider) {
    if (!ready) return;
    const guideUrl = `${window.location.origin}/ai/game-guide/v1.md`;
    const prompt = buildLaunchPrompt(options, guideUrl);
    // The outbound prompt contains the user's idea only after this explicit click.
    window.open(buildProviderUrl(provider, prompt), '_blank', 'noopener,noreferrer');
    setStatus(`Opened ${provider === 'chatgpt' ? 'ChatGPT' : 'Claude'} in a new tab. If the prompt does not appear, use Copy full prompt.`);
  }

  async function copyFullPrompt() {
    if (!ready) return;
    const guideUrl = `${window.location.origin}/ai/game-guide/v1.md`;
    try {
      // Local version of the same guide avoids losing clipboard user activation to a fetch.
      await navigator.clipboard.writeText(buildFullPrompt(options, guideUrl, getGameGuideMarkdown()));
      setStatus('Copied full game-building prompt and device guide. Paste it into any AI chat.');
    } catch {
      setStatus('Clipboard access was denied. Open the Markdown guide and copy it manually.');
    }
  }

  return <section className="sb-ai-builder" aria-label="Build your AI game prompt">
    <div className="sb-ai-builder-main">
      <div className="sb-ai-form-head">
        <span className="sb-ai-step">YOUR IDEA</span>
        <Chip variant="secondary">No genre required</Chip>
      </div>
      <TextField className="sb-ai-idea-field" name="game-idea" isRequired>
        <Label>What game do you want to make?</Label>
        <TextArea rows={6} maxLength={1000} value={idea} onChange={event=>{setIdea(event.target.value);setStatus('');}}
          placeholder="A tiny co-op game where two astronauts have to repair a spaceship before the oxygen runs out…" />
      </TextField>
      <p className="sb-ai-field-hint">Write naturally, in any language. One sentence is plenty. <span>{idea.length}/1000</span></p>
      <div className="sb-ai-options">
        <label className="sb-ai-option-label" htmlFor="sb-ai-genre">
          <span>Genre <small>Optional</small></span>
          <select id="sb-ai-genre" value={genre} onChange={event=>setGenre(event.target.value)}>
            {GENRES.map(([value,label])=><option value={value} key={value||'none'}>{label}</option>)}
          </select>
        </label>
        <label className="sb-ai-option-label" htmlFor="sb-ai-difficulty">
          <span>Difficulty <small>Optional</small></span>
          <select id="sb-ai-difficulty" value={difficulty} onChange={event=>setDifficulty(event.target.value)}>
            {DIFFICULTIES.map(([value,label])=><option value={value} key={value||'none'}>{label}</option>)}
          </select>
        </label>
      </div>
      <div className="sb-ai-prompt-actions">
        <Button variant="primary" className="sb-ai-copy-button" type="button" onPress={()=>void copyFullPrompt()} isDisabled={!ready}>
          Copy full prompt <span aria-hidden="true">↗</span>
        </Button>
        <Button variant="secondary" type="button" onPress={()=>openIn('chatgpt')} isDisabled={!ready}>Open in ChatGPT</Button>
        <Button variant="secondary" type="button" onPress={()=>openIn('claude')} isDisabled={!ready}>Open in Claude</Button>
      </div>
      <div className="sb-ai-builder-foot">
        <a href={GAME_IMPORT_PATH}>Import generated source</a>
        <a href="/ai/game-guide/v1.md" target="_blank" rel="noopener noreferrer">View as Markdown ↗</a>
        <a href="/ai/game-guide/v1.json" target="_blank" rel="noopener noreferrer">Machine-readable JSON ↗</a>
      </div>
      {status ? (
        <Alert status="default" className="sb-ai-status-alert">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Description><span role="status" aria-live="polite">{status}</span></Alert.Description>
          </Alert.Content>
        </Alert>
      ) : (
        <p className="sb-ai-status" role="status" aria-live="polite">{status}</p>
      )}
    </div>
    <aside className="sb-ai-device" aria-label="Target device and engine readiness">
      <div className="sb-ai-device-top"><span>TARGET DEVICE</span><span className="sb-ai-active">● GEN 01 · ACTIVE</span></div>
      <div className="sb-ai-device-screen">
        <span className="sb-ai-device-brand">SLOPBOY <small>1000</small></span>
        <div className="sb-ai-screen-art"><span className="sb-ai-pixel-moon"/><span className="sb-ai-pixel-hill"/><span className="sb-ai-pixel-sprite">✦</span></div>
        <small>160 × 144 · 4 INDEXED COLORS</small>
      </div>
      <div className="sb-ai-device-controls"><span>↑ ↓ ← →</span><span>A · B</span><span>START · SELECT</span></div>
      <p>Current AI authoring template target: Slopboy 1000. The KAPLAY runtime output path supports all four registered device profiles and curated games already exercise them; additional AI starter templates are still pending.</p>
      <div className="sb-ai-device-caution">KAPLAY source templates are available, but owner preview is currently blocked while the sandbox module-linking/runtime gate is repaired. Phaser 4 and PixiJS are registered as planned, not selectable engines.</div>
      <div className="mt-4 space-y-2" aria-label="Registered device profiles">
        <p className="text-[11px] font-semibold tracking-wider text-muted">DEVICE PROFILE CATALOG</p>
        {listV2HardwareProfiles().map(profile => (
          <div key={profile.id} className="flex items-center justify-between gap-3 rounded-md border border-separator px-3 py-2 text-xs">
            <span>{profile.id} · {profile.display.width}×{profile.display.height} · {profile.display.indexedColors} colors</span>
            <span className={ENGINE_REGISTRY.kaplay.templateDeviceProfiles.includes(profile.id) ? 'text-success' : 'text-muted'}>
              {ENGINE_REGISTRY.kaplay.templateDeviceProfiles.includes(profile.id) ? 'Authoring target' : 'Runtime compatible · template pending'}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-4 space-y-2" aria-label="Registered engine readiness">
        <p className="text-[11px] font-semibold tracking-wider text-muted">ENGINE READINESS</p>
        {Object.values(ENGINE_REGISTRY).map(engine => (
          <div key={engine.id} className="flex items-center justify-between gap-3 rounded-md border border-separator px-3 py-2 text-xs">
            <span>{engine.name} · {engine.version}</span>
            <span className="text-muted">{engine.availability.template === 'ready' ? 'Template ready' : engine.availability.template === 'legacy-only' ? 'Legacy only' : 'Planned'} · Preview {engine.availability.ownerPreview}</span>
          </div>
        ))}
      </div>
    </aside>
    <div className="sb-ai-privacy">No account or OAuth required to prepare a prompt. Clicking an AI button sends your idea to that service; nothing is submitted to Slopboy.</div>
  </section>;
}
