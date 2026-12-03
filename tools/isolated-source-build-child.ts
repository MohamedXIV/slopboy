/**
 * Isolated child-process entrypoint for building private source drafts (#32).
 * Invoked by tools/isolated-source-build-worker.ts with an empty environment (`env: {}`).
 * Never executes creator code; performs static AST validation and TS transpilation only.
 */
import { buildPrivateSourceBundle } from '../packages/cartridge/src/isolated-builder.ts';

const MAX_STDIN_BYTES = 96 * 1024;

async function main(): Promise<void> {
  const chunks: Buffer[] = [];
  let total = 0;

  for await (const chunk of process.stdin) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_STDIN_BYTES) {
      process.stdout.write(
        JSON.stringify({
          status: 'failed',
          code: 'MALFORMED_INPUT',
          diagnostics: [{ message: 'Build request exceeded maximum input size.' }],
        }),
      );
      return;
    }
    chunks.push(buf);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.concat(chunks, total).toString('utf8'));
  } catch {
    process.stdout.write(
      JSON.stringify({
        status: 'failed',
        code: 'MALFORMED_INPUT',
        diagnostics: [{ message: 'Build request was not valid JSON.' }],
      }),
    );
    return;
  }

  const result = buildPrivateSourceBundle(parsed);
  process.stdout.write(JSON.stringify(result));
}

main().catch(() => {
  process.exitCode = 1;
});
