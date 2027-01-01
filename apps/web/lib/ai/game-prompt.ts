import {GAME_IMPORT_PATH} from './game-guide.ts';
import {V2_DEVICE_1000, getV2HardwareProfile} from '../../../../packages/hardware/src/v2.ts';
import {describeDeviceOutput} from '../../../../packages/cartridge/src/agent-templates.ts';
import {ENGINE_REGISTRY} from '../../../../packages/cartridge/src/engine-registry.ts';

export type GamePromptOptions = {
  idea: string;
  genre?: string;
  difficulty?: string;
  deviceProfile?: string;
};

export type ChatProvider = 'chatgpt' | 'claude';

/** A free-form idea is enough; Genre is deliberately not a mandatory input. */
export function buildLaunchPrompt(options: GamePromptOptions, guideUrl: string): string {
  const idea = options.idea.trim();
  if (!idea) throw new Error('Please describe your game idea first.');
  const profile = getV2HardwareProfile(options.deviceProfile || V2_DEVICE_1000.id);
  if (!profile) throw new Error('Unknown Slopboy device profile. Choose a registered target device.');
  if (!ENGINE_REGISTRY.kaplay.templateDeviceProfiles.includes(profile.id)) {
    throw new Error(`KAPLAY does not yet have a maintained starter template for ${profile.id}.`);
  }
  const output = describeDeviceOutput(profile);
  const lines = [
    `Help me author a small original Slopboy cartridge for the selected ${profile.id} handheld target.`,
    `Target device: ${profile.id}; logical display ${output.width} × ${output.height}; ${output.colors} indexed colors; controls: ${profile.inputs.join(', ')}.`,
    `My game idea: ${idea}`,
  ];
  if (options.genre?.trim()) lines.push(`Optional style/Genre preference: ${options.genre.trim()}.`);
  if (options.difficulty?.trim()) lines.push(`Optional challenge preference: ${options.difficulty.trim()}.`);
  lines.push(
    `Official Slopboy v1 AI game guide: ${guideUrl}`,
    'Please read the guide if available. If you cannot open it, tell me so and ask me to paste it.',
    'You can infer a suitable Genre from my idea; do not require me to pick one.',
    `Use deviceProfile "${profile.id}" exactly in the manifest and match the selected target's resolution, indexed-color count, controls, engine status and API rules. Do not silently switch to another device profile.`,
    'Generate all visuals, music and sounds procedurally in code. Keep it source-only and use only documented engine and host APIs.',
    'Use only a maintained engine template whose authoring availability is explicitly ready. Phaser 4 and PixiJS are planned and must not be used as if they were executable. Do not make a generic HTML game.',
    'When finished, give me the complete src/game.ts in a copyable code block for the pinned KAPLAY source template. Do not claim a link has auto-imported or saved my source.',
    `Link back to Slopboy Import: ${new URL(GAME_IMPORT_PATH, guideUrl)}. Tell me to paste the source, sign in if needed, select Check source, then Save private draft. Older versions are in My Games → Manage → Version History.`,
    'Be honest about experimental engines and validation. Do not claim my game is uploaded, playable, shared or published.',
  );
  return lines.join('\n');
}

export function buildFullPrompt(options: GamePromptOptions, guideUrl: string, fullGuide: string): string {
  return `${buildLaunchPrompt(options, guideUrl)}\n\n--- OFFICIAL GAME GUIDE ---\n\n${fullGuide.trim()}`;
}

export function buildProviderUrl(provider: ChatProvider, prompt: string): string {
  const base = provider === 'chatgpt' ? 'https://chatgpt.com/' : 'https://claude.ai/new';
  return `${base}?q=${encodeURIComponent(prompt)}`;
}
