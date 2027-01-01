import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {V2_DEVICE_1000, listV2HardwareProfiles} from '../packages/hardware/src/v2.ts';
import {ENGINE_REGISTRY} from '../packages/cartridge/src/engine-registry.ts';
import {SAVE_MODES} from '../packages/runtime/src/save-capabilities.ts';
import {SOUND_EFFECT_IDS} from '../packages/runtime/src/sound-bank.ts';
import {getAgentCodingInstructions,getGameTemplate,getEngineCapabilities} from '../packages/cartridge/src/agent-templates.ts';
import {
  buildFullPrompt, buildLaunchPrompt, buildProviderUrl,
} from '../apps/web/lib/ai/game-prompt.ts';
import {getGameGuideContract, getGameGuideMarkdown} from '../apps/web/lib/ai/game-guide.ts';
import {GET as getMarkdown} from '../apps/web/app/ai/game-guide/v1.md/route.ts';
import {GET as getJson} from '../apps/web/app/ai/game-guide/v1.json/route.ts';
import {GET as getLlms} from '../apps/web/app/llms.txt/route.ts';

const GUIDE_URL = 'https://preview.example.test/ai/game-guide/v1.md';

test('an ordinary game idea is sufficient: Genre and difficulty stay optional', () => {
  const prompt = buildLaunchPrompt({idea:'  I want a tiny game about a lost robot  '}, GUIDE_URL);
  assert.match(prompt, /My game idea: I want a tiny game about a lost robot/);
  assert.match(prompt, /infer a suitable Genre/);
  assert.doesNotMatch(prompt, /Optional style\/Genre preference:/);
  assert.doesNotMatch(prompt, /Optional challenge preference:/);
  assert.ok(prompt.includes(GUIDE_URL));
  assert.ok(prompt.includes(new URL("/import", GUIDE_URL).href));
  assert.doesNotMatch(prompt, /playSfx/, 'Engine APIs live in the linked canonical guide, not duplicated in the launch prompt.');
  assert.match(prompt, /complete src\/game\.ts in a copyable code block/);
  assert.match(prompt, /Do not claim a link has auto-imported/);
  assert.throws(() => buildLaunchPrompt({idea:'  '}, GUIDE_URL), /describe your game idea/);
  const pocketPrompt = buildLaunchPrompt({idea:'Square-screen puzzle',deviceProfile:'slopboy-pocket'}, GUIDE_URL);
  assert.match(pocketPrompt, /slopboy-pocket/);
  assert.match(pocketPrompt, /128 × 128/);
  assert.match(pocketPrompt, /16 indexed colors/);
  assert.match(pocketPrompt, /deviceProfile "slopboy-pocket"/);
});

test('Genre guides the prompt when selected without hard-binding an engine', () => {
  const prompt = buildLaunchPrompt({idea:'A falling stars game',genre:'Puzzle',difficulty:'Relaxed'}, GUIDE_URL);
  assert.match(prompt, /Optional style\/Genre preference: Puzzle/);
  assert.match(prompt, /Optional challenge preference: Relaxed/);
  assert.doesNotMatch(prompt, /you must use Phaser/i);
});

test('ChatGPT and Claude links encode Unicode and special characters without losing the idea', () => {
  const prompt = buildLaunchPrompt({idea:'لعبة ألغاز مع أصحابي & 🎮? #1'}, GUIDE_URL);
  for (const provider of ['chatgpt','claude'] as const) {
    const url = new URL(buildProviderUrl(provider, prompt));
    assert.equal(url.protocol, 'https:');
    assert.equal(url.hostname, provider === 'chatgpt' ? 'chatgpt.com' : 'claude.ai');
    assert.equal(url.pathname, provider === 'chatgpt' ? '/' : '/new');
    assert.equal(url.searchParams.get('q'), prompt);
    assert.equal([...url.searchParams.keys()].length, 1);
  }
});

test('full copy prompt includes canonical guide when available', () => {
  const markdown = getGameGuideMarkdown();
  const prompt = buildFullPrompt({idea:'A 2-player rhythm puzzle'}, GUIDE_URL, markdown);
  assert.match(prompt, /OFFICIAL GAME GUIDE/);
  assert.ok(prompt.includes(markdown.trim()));
  assert.match(prompt, /Genre is optional/);
});

test('versioned Markdown and JSON mirror the canonical V2 device and engine registry', async () => {
  const contract = getGameGuideContract();
  assert.equal(contract.schemaVersion, 1);
  assert.equal(contract.genreRequired, false);
  assert.deepEqual(contract.mediaPolicy, {visuals:'procedural', audio:'procedural', assetUploads:false});
  assert.equal(contract.soundBank.playSfx, true);
  assert.equal(contract.soundBank.playTone, true);
  assert.equal(contract.soundBank.count, SOUND_EFFECT_IDS.length);
  assert.deepEqual(contract.soundBank.ids, [...SOUND_EFFECT_IDS]);
  assert.equal(contract.publishAutomatically, false);
  assert.equal(contract.delivery.importPath, '/import');
  assert.equal(contract.delivery.currentMethod, 'copy-source-manually');
  assert.equal(contract.delivery.autoFilledImportAvailable, false);
  assert.equal(contract.delivery.playablePreviewAvailable, false);
  assert.equal(contract.delivery.versionPolicy, 'append-only-private-revisions-with-server-issued-identities');
  assert.deepEqual(contract.device.display, V2_DEVICE_1000.display);
  assert.deepEqual(contract.device.inputs, V2_DEVICE_1000.inputs);
  assert.equal(contract.device.revision, V2_DEVICE_1000.revision);
  assert.deepEqual(contract.devices.map(device => device.id), listV2HardwareProfiles().map(profile => profile.id));
  assert.deepEqual(contract.devices[0], contract.device);
  assert.equal(contract.engines.length, Object.keys(ENGINE_REGISTRY).length);
  for (const engine of contract.engines) {
    const canonical = ENGINE_REGISTRY[engine.id];
    assert.equal(engine.version, canonical.version);
    assert.equal(engine.status, canonical.status);
    assert.equal(engine.adapterProtocol, canonical.adapterProtocol);
    assert.deepEqual(engine.allowedImports, canonical.allowedImports);
  }
  const pocketContract = getGameGuideContract('slopboy-pocket');
  assert.equal(pocketContract.device.id, 'slopboy-pocket');
  assert.deepEqual(pocketContract.device.display, {width:128,height:128,indexedColors:16});
  assert.match(getGameGuideMarkdown('slopboy-pocket'), /Target device: slopboy-pocket/);
  const md = await getMarkdown();
  assert.equal(md.headers.get('content-type'), 'text/markdown; charset=utf-8');
  assert.equal(md.headers.get('x-content-type-options'), 'nosniff');
  const markdown = await md.text();
  assert.match(markdown, /Genre is optional/);
  assert.match(markdown, /music and sound procedurally from code/);
  assert.match(markdown, /playSfx/);
  assert.match(markdown, /playTone/);
  assert.match(markdown, /`jump`/);
  assert.match(markdown, /`coin`/);
  assert.match(markdown, /open creative playground/i);
  assert.match(markdown, /160 × 144/);
  assert.match(markdown, /`kaplay`.*experimental/);
  assert.match(markdown, /legacy Creator Kit v0\.1/i);
  assert.match(markdown, /Copy source/);
  assert.match(markdown, /\[Open Slopboy Import\]\(\/import\)/);
  assert.match(markdown, /a link alone does not transfer or prefill the source/i);
  assert.match(markdown, /save as a new private revision/);
  assert.match(markdown, /do not invent a prefilled Slopboy import URL/i);
  assert.doesNotMatch(markdown, /64 KiB|8 KiB|512 KiB|4 audio voices/i);
  const pocketMd = await getMarkdown(new Request('https://preview.example.test/ai/game-guide/v1.md?deviceProfile=slopboy-pocket'));
  assert.match(await pocketMd.text(), /Target device: slopboy-pocket/);
  const json = await getJson();
  assert.match(json.headers.get('content-type') || '', /application\/json/);
  assert.deepEqual(await json.json(), contract);
  const pocketJson = await getJson(new Request('https://preview.example.test/ai/game-guide/v1.json?deviceProfile=slopboy-pocket'));
  assert.equal((await pocketJson.json()).device.id, 'slopboy-pocket');
});

test('llms.txt points only to public documentation and never advertises ready uploads', async () => {
  const response = await getLlms();
  assert.equal(response.headers.get('content-type'), 'text/plain; charset=utf-8');
  const text = await response.text();
  assert.match(text, /\/ai\/game-guide\/v1\.md/);
  assert.match(text, /\/ai\/game-guide\/v1\.json/);
  assert.match(text, /Genre is optional/);
  assert.match(text, /experimental/);
});

test('UI defaults to no Genre, supports both providers and never uploads an idea to Slopboy', async () => {
  const component = await readFile(new URL('../apps/web/components/ai/AIGameBuilder.tsx', import.meta.url),'utf8');
  assert.match(component, /useState\(''\)/);
  assert.match(component, /\['','No preference — surprise me'\]/);
  assert.match(component, /isDisabled=\{!ready\}/);
  assert.match(component, /openIn\('chatgpt'\)/);
  assert.match(component, /openIn\('claude'\)/);
  assert.doesNotMatch(component, /fetch\('\/api\//);
});

test('public and agent guides share implemented save boundaries without advertising adapter or cloud readiness',()=>{
  const contract=getGameGuideContract().saveAuthoring;
  assert.deepEqual(contract.modes,SAVE_MODES);
  assert.equal(contract.missingDeclaration,'unknown-legacy');
  assert.equal(contract.manualCapture.method,'serialize');
  assert.equal(contract.cloud.publicAvailability,false);
  assert.equal(contract.inferFromGenre,false);
  for(const text of [getGameGuideMarkdown(),getAgentCodingInstructions('kaplay'),
    getGameTemplate({engineId:'pixel-v1'}).files['README.md'],getEngineCapabilities({engineId:'kaplay'}).guidelines]){
    assert.match(text,/saveCapabilities/);
    assert.match(text,/serialize\(ctx\): string returning CURRENT state/);
    assert.match(text,/KAPLAY host storage is experimental/);
    assert.match(text,/not publicly available/);
    assert.match(text,/does not let creators choose custom saveCapabilities/);
  }
  assert.equal(getGameTemplate({engineId:'kaplay'}).manifest.saveCapabilities,undefined);
});
