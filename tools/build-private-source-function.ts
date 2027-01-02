/**
 * Build the deployable Neon Function package.
 *
 * esbuild is fetched at an exact version through npx so the game platform does
 * not add another long-lived runtime dependency or modify the application lock.
 */
import {spawnSync} from 'node:child_process';
import {copyFileSync, mkdirSync, rmSync, statSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sourceDirectory = join(root, 'functions', 'private-source-build');
const outputDirectory = join(sourceDirectory, 'dist');
const esbuildVersion = '0.25.12';
const workerOutput = join(outputDirectory, 'worker.cjs');

rmSync(outputDirectory, {recursive: true, force: true});
mkdirSync(outputDirectory, {recursive: true});
copyFileSync(join(sourceDirectory, 'index.mjs'), join(outputDirectory, 'index.mjs'));

const executable = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const result = spawnSync(executable, [
  '--yes',
  `--package=esbuild@${esbuildVersion}`,
  'esbuild',
  'functions/private-source-build/worker.ts',
  '--bundle',
  '--platform=node',
  '--format=cjs',
  '--target=node24',
  '--minify',
  `--outfile=${workerOutput}`,
], {
  cwd: root,
  stdio: 'inherit',
  shell: process.platform === 'win32',
  windowsHide: true,
});

if (result.error) throw result.error;
if (result.status !== 0) {
  throw new Error(`esbuild ${esbuildVersion} exited with status ${String(result.status)}`);
}

const entrypointBytes = statSync(join(outputDirectory, 'index.mjs')).size;
const workerBytes = statSync(workerOutput).size;
if (entrypointBytes === 0 || workerBytes < 32_000) {
  throw new Error('Private source Function package is incomplete.');
}

process.stdout.write(
  `Prepared functions/private-source-build/dist (index.mjs=${entrypointBytes} bytes, worker.cjs=${workerBytes} bytes, esbuild=${esbuildVersion})\n`,
);
