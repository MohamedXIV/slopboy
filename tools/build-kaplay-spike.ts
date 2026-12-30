/**
 * Self-host the exact pinned KAPLAY ESM runtime inside a fixed opaque iframe
 * document. No CDN, runtime JS imports, arbitrary source compilation or eval.
 * Also emits the pinned runtime shell for authorized owner-only private previews (#32).
 */
import {readFile, mkdir, writeFile} from "node:fs/promises";
import {resolve, dirname} from "node:path";
import {createHash} from "node:crypto";
import ts from "typescript";
import {validateManifestV2, validateCartridgeSource} from "../packages/cartridge/src/manifest-v2.ts";
import {V2_DEVICE_1000, matchesCartridgeRequirements} from "../packages/hardware/src/v2.ts";

const root = resolve(import.meta.dirname, "..");
const engineVersion = "3001.0.19";
const output = resolve(root, "apps/web/public/v2/kaplay-spike.html");
const literal = (source: string) => JSON.stringify(source)
  .replace(/</g, "\\u003c")
  .replace(/\u2028/g, "\\u2028")
  .replace(/\u2029/g, "\\u2029");

let cachedEnginePromise: Promise<string> | null = null;

async function loadKaplayEngineSource(): Promise<string> {
  if (cachedEnginePromise) return cachedEnginePromise;
  cachedEnginePromise = (async () => {
    const candidates = [
      resolve(root, "node_modules/kaplay/dist/kaplay.mjs"),
      resolve(root, "apps/web/node_modules/kaplay/dist/kaplay.mjs"),
    ];
    for (const candidate of candidates) {
      try {
        return await readFile(candidate, "utf8");
      } catch {
        // Fall through to next candidate or checked-in runtime shell fallback.
      }
    }
    const existingShell = await readFile(resolve(root, "apps/web/public/v2/kaplay-runtime-shell.html"), "utf8");
    const match = existingShell.match(/const engineSource = ("(?:[^"\\]|\\.)*");/);
    if (!match) {
      throw Error("KAPLAY engine source unavailable in node_modules and kaplay-runtime-shell.html");
    }
    const extracted: unknown = JSON.parse(match[1]);
    if (typeof extracted !== "string" || extracted.length < 10_000) {
      throw Error("Extracted KAPLAY engine source is invalid");
    }
    return extracted;
  })();
  return cachedEnginePromise;
}

export async function buildKaplaySpike(preloadedEngine?: string): Promise<{bytes:number; codeBytes:number; runtimeBytes:number; sha256:string}> {
  const [manifestText, game, shell, engine] = await Promise.all([
    readFile(resolve(root, "examples/kaplay-spike/manifest.json"), "utf8"),
    readFile(resolve(root, "examples/kaplay-spike/game.mjs"), "utf8"),
    readFile(resolve(root, "tools/kaplay-spike-document.html"), "utf8"),
    preloadedEngine ? Promise.resolve(preloadedEngine) : loadKaplayEngineSource()
  ]);
  const manifest = JSON.parse(manifestText);
  const hardware = V2_DEVICE_1000;
  if (manifest.format !== "slopboy-v2-spike-cartridge" || manifest.engine !== "kaplay" ||
      manifest.engineVersion !== engineVersion || manifest.hardware?.id !== hardware.id ||
      manifest.hardware?.revision !== hardware.revision ||
      !matchesCartridgeRequirements(hardware, manifest.requirements)) {
    throw Error("KAPLAY spike cartridge is incompatible with the versioned hardware");
  }
  const codeBytes = Buffer.byteLength(game);
  // No retro CPU/RAM/ROM/code/save/audio limits. Any size ceilings below are
  // temporary platform build-safety guards, not virtual-device rules.
  const runtimeBytes = Buffer.byteLength(engine);
  // Shared engine is not charged against individual game's cartridge limit.
  if (runtimeBytes > 5 * 1024 * 1024) throw Error("KAPLAY dependency unexpectedly large for spike build");
  if (!shell.includes("__KAPLAY_ENGINE_SOURCE__") || !shell.includes("__SLOPBOY_CARTRIDGE_SOURCE__")) {
    throw Error("Spike sandbox template is incomplete");
  }
  const html = shell
    .replace("__KAPLAY_ENGINE_SOURCE__", () => literal(engine))
    .replace("__SLOPBOY_CARTRIDGE_SOURCE__", () => literal(game));
  if (Buffer.byteLength(html) > 8 * 1024 * 1024) throw Error("Sandbox test bundle exceeds platform safety ceiling");
  await mkdir(dirname(output), {recursive:true});
  await writeFile(output, html, "utf8");
  return {bytes:Buffer.byteLength(html), codeBytes, runtimeBytes, sha256:createHash("sha256").update(html).digest("hex")};
}

async function buildVettedKaplayExample(exampleDir: string, outputFile: string, label: string, engine: string): Promise<void> {
  // Vetted, bundled local examples only — never a user-upload compiler.
  const [manifestText, source, shell] = await Promise.all([
    readFile(resolve(root, exampleDir, "manifest.json"), "utf8"),
    readFile(resolve(root, exampleDir, "src/game.ts"), "utf8"),
    readFile(resolve(root, "tools/kaplay-spike-document.html"), "utf8"),
  ]);
  const { engine: descriptor } = validateManifestV2(JSON.parse(manifestText));
  if (descriptor.id !== "kaplay" || descriptor.version !== engineVersion) throw Error(`Unexpected ${label} engine`);
  validateCartridgeSource(source, descriptor);
  const transpiled = ts.transpileModule(source, {
    fileName: "game.ts",
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022, verbatimModuleSyntax: false }
  }).outputText;
  if (/\bfrom\s*["']|\bimport\s*\(/.test(transpiled)) throw Error(`${label} output contains unresolved imports`);
  const html = shell
    .replace("__KAPLAY_ENGINE_SOURCE__", () => literal(engine))
    .replace("__SLOPBOY_CARTRIDGE_SOURCE__", () => literal(transpiled));
  if (Buffer.byteLength(html) > 8 * 1024 * 1024) throw Error(`${label} sandbox exceeds size limit`);
  const path = resolve(root, outputFile);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, html, "utf8");
}

async function buildKaplayRuntimeShell(engine: string): Promise<void> {
  const shell = await readFile(resolve(root, "tools/kaplay-spike-document.html"), "utf8");
  if (!shell.includes("__KAPLAY_ENGINE_SOURCE__") || !shell.includes("__SLOPBOY_CARTRIDGE_SOURCE__")) {
    throw Error("KAPLAY runtime shell template is incomplete");
  }
  const html = shell.replace("__KAPLAY_ENGINE_SOURCE__", () => literal(engine));
  if (Buffer.byteLength(html) > 8 * 1024 * 1024) throw Error("KAPLAY runtime shell exceeds size limit");
  const path = resolve(root, "apps/web/public/v2/kaplay-runtime-shell.html");
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, html, "utf8");
}

loadKaplayEngineSource()
  .then((engine) =>
    Promise.all([
      buildKaplaySpike(engine),
      buildVettedKaplayExample("examples/kaplay-gem-miner", "apps/web/public/v2/kaplay-gem-miner.html", "Gem Miner", engine),
      buildVettedKaplayExample("examples/kaplay-star-hopper", "apps/web/public/v2/kaplay-star-hopper.html", "Star Hopper", engine),
      buildVettedKaplayExample("examples/kaplay-crypt-blade", "apps/web/public/v2/kaplay-crypt-blade.html", "Crypt Blade", engine),
      buildVettedKaplayExample("examples/kaplay-sky-climber", "apps/web/public/v2/kaplay-sky-climber.html", "Sky Climber", engine),
      buildVettedKaplayExample("examples/kaplay-pocket-pulse", "apps/web/public/v2/kaplay-pocket-pulse.html", "Pocket Pulse", engine),
      buildVettedKaplayExample("examples/kaplay-neon-drift", "apps/web/public/v2/kaplay-neon-drift.html", "Neon Drift", engine),
      buildVettedKaplayExample("examples/kaplay-prism-realm", "apps/web/public/v2/kaplay-prism-realm.html", "Prism Realm", engine),
      buildKaplayRuntimeShell(engine),
    ]),
  )
  .then(([meta]) => console.log("KAPLAY pinned sandboxes", meta))
  .catch(error => {console.error(error); process.exitCode = 1;});
