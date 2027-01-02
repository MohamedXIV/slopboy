/**
 * Disposable compiler worker for the private-source Neon Function.
 *
 * This process receives only the bounded four-field build input. The parent
 * starts it with an explicit environment allowlist and is responsible for the
 * hard SIGKILL wall-clock/output limits.
 */
import {readFileSync} from 'node:fs';
import {runIsolatedPrivateSourceBuild} from '../../packages/cartridge/src/isolated-builder.ts';

const MAX_INPUT_BYTES = 72 * 1024;

async function main() {
  const raw = readFileSync(0);
  if (raw.byteLength === 0 || raw.byteLength > MAX_INPUT_BYTES) {
    process.stdout.write(JSON.stringify({
      status: 'failed',
      state: 'failed',
      code: 'MALFORMED_INPUT',
      diagnostics: [{message: 'Build request exceeded the worker input limit.'}],
      transitions: [
        {state: 'queued', at: Date.now()},
        {state: 'failed', at: Date.now()},
      ],
      durationMs: 0,
    }));
    return;
  }

  let input: unknown;
  try {
    input = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(raw));
  } catch {
    process.stdout.write(JSON.stringify({
      status: 'failed',
      state: 'failed',
      code: 'MALFORMED_INPUT',
      diagnostics: [{message: 'Build request was not valid JSON.'}],
      transitions: [
        {state: 'queued', at: Date.now()},
        {state: 'failed', at: Date.now()},
      ],
      durationMs: 0,
    }));
    return;
  }

  const result = await runIsolatedPrivateSourceBuild(input, {timeoutMs: 4_000});
  process.stdout.write(JSON.stringify(result));
}

main().catch(() => {
  // Do not print submitted source, parser diagnostics, or environment details.
  process.exitCode = 1;
});
