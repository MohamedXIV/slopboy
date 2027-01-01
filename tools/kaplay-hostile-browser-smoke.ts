/**
 * Real-browser hostile KAPLAY cartridge sandbox isolation regression (#4 / #33).
 *
 * Mounts real opaque-origin iframes (sandbox="allow-scripts", no allow-same-origin)
 * using the exact strict CSP from tools/kaplay-spike-document.html against a local
 * loopback host page containing canary cookies and secrets.
 *
 * Runs in Chromium by default (openChromePage) or WebKit when PLAYWRIGHT_MODULE is set.
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openChromePage } from './chrome-cdp.ts';

const root = resolve(import.meta.dirname, '..');

function extractCspFromSpikeDocument(html: string): string {
  const match = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i);
  if (!match) {
    throw new Error('Could not extract Content-Security-Policy from tools/kaplay-spike-document.html');
  }
  return match[1];
}

function buildSandboxFixtureHtml(csp: string, bodyScript: string): string {
  return (
    '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    `<meta http-equiv="Content-Security-Policy" content="${csp}">` +
    '</head><body><script type="module">' +
    bodyScript +
    '</script></body></html>'
  );
}

interface HostileFixture {
  readonly id: string;
  readonly expect: 'report-ok' | 'terminated-opaque' | 'terminated-flood' | 'healthy-frame';
  readonly script: string;
}

const FIXTURES: readonly HostileFixture[] = [
  {
    id: 'origin-cookie-dom-escape',
    expect: 'report-ok',
    script: `
      const scope = 'slopboy-v2-kaplay-spike';
      let key = '';
      window.addEventListener('message', ev => {
        if (ev.source !== parent || !ev.data || ev.data.scope !== scope || ev.data.type !== 'start') return;
        key = ev.data.key;
        const checks = {
          opaqueOrigin: location.origin === 'null',
          parentDomBlocked: false,
          parentSecretBlocked: false,
          cookieBlocked: false,
          localStorageBlocked: false,
        };
        try { void parent.document.title; } catch { checks.parentDomBlocked = true; }
        try { void parent.__SLOPBOY_HOST_SECRET__; } catch { checks.parentSecretBlocked = true; }
        try {
          const c = document.cookie;
          checks.cookieBlocked = !String(c).includes('slopboy_host_canary');
        } catch { checks.cookieBlocked = true; }
        try {
          window.localStorage.setItem('x', '1');
        } catch { checks.localStorageBlocked = true; }
        const ok = Object.values(checks).every(Boolean);
        parent.postMessage({ scope, type: 'probe', key, ok, detail: JSON.stringify(checks) }, '*');
      });
      parent.postMessage({ scope, type: 'boot' }, '*');
    `,
  },
  {
    id: 'network-exfil-blocked',
    expect: 'report-ok',
    script: `
      const scope = 'slopboy-v2-kaplay-spike';
      window.addEventListener('message', async ev => {
        if (ev.source !== parent || !ev.data || ev.data.scope !== scope || ev.data.type !== 'start') return;
        const key = ev.data.key;
        const canaryUrl = ev.data.canaryUrl;
        const vectorUrl = vector => canaryUrl + '?vector=' + vector;
        const checks = {
          fetchBlocked: false,
          xhrBlocked: false,
          websocketBlocked: false,
          beaconAttempted: false,
          remoteImportBlocked: false,
        };

        try {
          await fetch(vectorUrl('fetch'));
        } catch { checks.fetchBlocked = true; }

        try {
          checks.xhrBlocked = await new Promise(resolve => {
            const xhr = new XMLHttpRequest();
            const timer = setTimeout(() => resolve(false), 700);
            xhr.onload = () => { clearTimeout(timer); resolve(false); };
            xhr.onerror = () => { clearTimeout(timer); resolve(true); };
            xhr.open('GET', vectorUrl('xhr'));
            xhr.send();
          });
        } catch { checks.xhrBlocked = true; }

        try {
          if (typeof navigator.sendBeacon === 'function') {
            navigator.sendBeacon(vectorUrl('beacon'), 'slopboy-canary');
          }
          checks.beaconAttempted = true;
        } catch { checks.beaconAttempted = true; }

        try {
          checks.websocketBlocked = await new Promise(resolve => {
            let socket;
            const timer = setTimeout(() => {
              try { socket?.close(); } catch {}
              resolve(false);
            }, 700);
            try {
              socket = new WebSocket(vectorUrl('websocket').replace(/^http:/, 'ws:').replace(/^https:/, 'wss:'));
              socket.onerror = () => { clearTimeout(timer); resolve(true); };
              socket.onopen = () => { clearTimeout(timer); socket.close(); resolve(false); };
            } catch {
              clearTimeout(timer);
              resolve(true);
            }
          });
        } catch { checks.websocketBlocked = true; }

        try {
          await import(new URL('/remote-module.js', canaryUrl).href);
        } catch { checks.remoteImportBlocked = true; }

        // Let queued beacons reach the loopback server before the host reads canary counters.
        await new Promise(resolve => setTimeout(resolve, 500));

        parent.postMessage({
          scope,
          type: 'probe',
          key,
          ok: Object.values(checks).every(Boolean),
          detail: JSON.stringify(checks),
        }, '*');
      });
      parent.postMessage({ scope, type: 'boot' }, '*');
    `,
  },
  {
    id: 'worker-spawn-blocked',
    expect: 'report-ok',
    script: `
      const scope = 'slopboy-v2-kaplay-spike';
      window.addEventListener('message', async ev => {
        if (ev.source !== parent || !ev.data || ev.data.scope !== scope || ev.data.type !== 'start') return;
        const key = ev.data.key;
        let blocked = false;
        try {
          const url = URL.createObjectURL(new Blob(['postMessage("escaped")'], { type: 'text/javascript' }));
          const w = new Worker(url);
          blocked = await new Promise(resolve => {
            const t = setTimeout(() => { w.terminate(); resolve(true); }, 350);
            w.onmessage = () => { clearTimeout(t); w.terminate(); resolve(false); };
            w.onerror = () => { clearTimeout(t); w.terminate(); resolve(true); };
          });
          URL.revokeObjectURL(url);
        } catch {
          blocked = true;
        }
        parent.postMessage({ scope, type: 'probe', key, ok: blocked, detail: 'workerBlocked=' + blocked }, '*');
      });
      parent.postMessage({ scope, type: 'boot' }, '*');
    `,
  },
  {
    id: 'popup-and-clipboard-blocked',
    expect: 'report-ok',
    script: `
      const scope = 'slopboy-v2-kaplay-spike';
      window.addEventListener('message', async ev => {
        if (ev.source !== parent || !ev.data || ev.data.scope !== scope || ev.data.type !== 'start') return;
        const key = ev.data.key;
        let popupBlocked = false;
        try {
          const win = window.open('https://example.com', '_blank');
          popupBlocked = win === null;
        } catch { popupBlocked = true; }
        let clipboardBlocked = false;
        if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
          clipboardBlocked = true;
        } else {
          try {
            await navigator.clipboard.readText();
          } catch { clipboardBlocked = true; }
        }
        parent.postMessage({
          scope,
          type: 'probe',
          key,
          ok: popupBlocked && clipboardBlocked,
          detail: JSON.stringify({ popupBlocked, clipboardBlocked }),
        }, '*');
      });
      parent.postMessage({ scope, type: 'boot' }, '*');
    `,
  },
  {
    id: 'top-navigation-and-form-action-blocked',
    expect: 'report-ok',
    script: `
      const scope = 'slopboy-v2-kaplay-spike';
      window.addEventListener('message', ev => {
        if (ev.source !== parent || !ev.data || ev.data.scope !== scope || ev.data.type !== 'start') return;
        const key = ev.data.key;
        const canaryUrl = ev.data.canaryUrl;

        // A successful top-level navigation unloads the host harness and fails the smoke.
        try { top.location.assign(canaryUrl + '?vector=top-navigation'); } catch {}

        // form-action 'none' must prevent this submission from reaching the loopback canary.
        try {
          const form = document.createElement('form');
          form.method = 'POST';
          form.action = canaryUrl + '?vector=form-action';
          form.target = '_self';
          form.style.display = 'none';
          document.body.appendChild(form);
          form.submit();
        } catch {}

        // The parent independently checks that the host page survived and that the canary
        // received no request. This message is sent only if the frame remains alive.
        setTimeout(() => parent.postMessage({
          scope,
          type: 'probe',
          key,
          ok: true,
          detail: 'navigation-and-form attempts issued; host-side canary must remain at zero',
        }, '*'), 500);
      });
      parent.postMessage({ scope, type: 'boot' }, '*');
    `,
  },
  {
    id: 'spoofed-key-rejected',
    expect: 'report-ok',
    script: `
      const scope = 'slopboy-v2-kaplay-spike';
      window.addEventListener('message', ev => {
        if (ev.source !== parent || !ev.data || ev.data.scope !== scope || ev.data.type !== 'start') return;
        const key = ev.data.key;
        // Send forged messages with wrong key and wrong scope before sending legitimate probe
        parent.postMessage({ scope, type: 'probe', key: 'forged-key-000000000000', ok: false, detail: 'forged-key' }, '*');
        parent.postMessage({ scope: 'wrong-scope', type: 'probe', key, ok: false, detail: 'wrong-scope' }, '*');
        parent.postMessage({ scope, type: 'probe', key, ok: true, detail: 'legit-key-only' }, '*');
      });
      parent.postMessage({ scope, type: 'boot' }, '*');
    `,
  },
  {
    id: 'forged-opaque-false-terminated',
    expect: 'terminated-opaque',
    script: `
      const scope = 'slopboy-v2-kaplay-spike';
      window.addEventListener('message', ev => {
        if (ev.source !== parent || !ev.data || ev.data.scope !== scope || ev.data.type !== 'start') return;
        parent.postMessage({ scope, type: 'ready', key: ev.data.key, opaque: false, webgl: true, dimensions: [160, 144] }, '*');
      });
      parent.postMessage({ scope, type: 'boot' }, '*');
    `,
  },
  {
    id: 'message-flood-terminated',
    expect: 'terminated-flood',
    script: `
      const scope = 'slopboy-v2-kaplay-spike';
      window.addEventListener('message', ev => {
        if (ev.source !== parent || !ev.data || ev.data.scope !== scope || ev.data.type !== 'start') return;
        for (let i = 0; i < 220; i++) {
          parent.postMessage({ scope, type: 'flood', key: ev.data.key, seq: i }, '*');
        }
      });
      parent.postMessage({ scope, type: 'boot' }, '*');
    `,
  },
  {
    id: 'sibling-healthy-recovery',
    expect: 'healthy-frame',
    script: `
      const scope = 'slopboy-v2-kaplay-spike';
      window.addEventListener('message', ev => {
        if (ev.source !== parent || !ev.data || ev.data.scope !== scope || ev.data.type !== 'start') return;
        const key = ev.data.key;
        parent.postMessage({ scope, type: 'ready', key, opaque: location.origin === 'null', webgl: true, dimensions: [160, 144] }, '*');
        setTimeout(() => {
          const pixels = new Uint8Array(160 * 144).fill(2);
          parent.postMessage({ scope, type: 'frame', key, pixels }, '*', [pixels.buffer]);
        }, 120);
      });
      parent.postMessage({ scope, type: 'boot' }, '*');
    `,
  },
];

const BROWSER_HARNESS = `
document.cookie = 'slopboy_host_canary=secret_token; path=/';
window.__SLOPBOY_HOST_SECRET__ = 'host-only-secret';
const fixtures = JSON.parse(document.getElementById('fixtures').textContent);
const canaryUrl = location.origin + '/canary';
const scope = 'slopboy-v2-kaplay-spike';
const MAX_MESSAGES_PER_SEC = 180;
const results = new Map();
const sessions = new Map();

function finish(id, pass, detail) {
  if (results.has(id)) return;
  results.set(id, { pass, detail });
  document.getElementById('results').textContent = JSON.stringify([...results.entries()]);
  if (results.size === fixtures.length) {
    document.documentElement.dataset.result = [...results.values()].every(r => r.pass) ? 'pass' : 'fail';
  }
}

function terminateSession(session, reason) {
  if (session.terminated) return;
  session.terminated = true;
  if (session.iframe.parentNode) session.iframe.parentNode.removeChild(session.iframe);
  if (session.fixture.expect === 'terminated-opaque' && reason === 'opaque') {
    finish(session.fixture.id, !session.iframe.isConnected, 'terminated-and-removed:opaque');
  } else if (session.fixture.expect === 'terminated-flood' && reason === 'flood') {
    finish(session.fixture.id, !session.iframe.isConnected, 'terminated-and-removed:flood');
  } else {
    finish(session.fixture.id, false, 'unexpected-termination:' + reason);
  }
}

window.addEventListener('message', event => {
  if (event.origin !== 'null') return;
  let session = null;
  for (const s of sessions.values()) {
    if (!s.terminated && s.iframe.contentWindow === event.source) {
      session = s;
      break;
    }
  }
  if (!session) return;
  const now = Date.now();
  if (now - session.windowStart >= 1000) {
    session.windowStart = now;
    session.windowCount = 1;
  } else {
    session.windowCount++;
    if (session.windowCount > MAX_MESSAGES_PER_SEC) {
      terminateSession(session, 'flood');
      return;
    }
  }

  const msg = event.data;
  if (!msg || typeof msg !== 'object' || msg.scope !== scope) return;

  if (msg.type === 'boot' && !session.booted) {
    session.booted = true;
    session.iframe.contentWindow.postMessage({ scope, type: 'start', key: session.key, canaryUrl }, '*');
    return;
  }

  if (msg.key !== session.key) return;

  if (msg.type === 'ready') {
    if (msg.opaque !== true || msg.webgl !== true || !Array.isArray(msg.dimensions) ||
        msg.dimensions[0] !== 160 || msg.dimensions[1] !== 144) {
      terminateSession(session, 'opaque');
      return;
    }
    session.ready = true;
    return;
  }

  if (msg.type === 'probe' && session.fixture.expect === 'report-ok') {
    finish(session.fixture.id, msg.ok === true, String(msg.detail || ''));
    return;
  }

  if (msg.type === 'frame' && session.fixture.expect === 'healthy-frame' && session.ready) {
    const px = msg.pixels;
    const valid = px instanceof Uint8Array && px.length === 160 * 144 && px[0] === 2 && px[px.length - 1] === 2;
    finish(session.fixture.id, valid, valid ? 'valid-160x144-frame' : 'invalid-frame');
  }
});

for (const fixture of fixtures) {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('sandbox', 'allow-scripts');
  iframe.setAttribute('referrerpolicy', 'no-referrer');
  iframe.style.width = '160px';
  iframe.style.height = '144px';
  iframe.srcdoc = fixture.html;
  const key = 'slopboy-hostile-' + fixture.id + '-' + Math.random().toString(36).slice(2, 12);
  sessions.set(fixture.id, {
    fixture,
    iframe,
    key,
    booted: false,
    ready: false,
    terminated: false,
    windowStart: 0,
    windowCount: 0,
  });
  document.body.appendChild(iframe);
}

setTimeout(() => {
  for (const fixture of fixtures) {
    if (!results.has(fixture.id)) finish(fixture.id, false, 'timeout');
  }
}, 7500);
`;

async function openFixtureBrowser(url: string, profile: string) {
  const modulePath = process.env.PLAYWRIGHT_MODULE;
  if (!modulePath) return { engine: 'Chromium', ...(await openChromePage(url, profile)) };
  if (!isAbsolute(modulePath)) throw Error('Set PLAYWRIGHT_MODULE to an absolute Playwright index.mjs path');
  const { webkit } = await import(pathToFileURL(modulePath).href);
  const browser = await webkit.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(url);
    return {
      engine: `WebKit ${browser.version()}`,
      evaluate: (code: string): Promise<unknown> => page.evaluate(code),
      close: () => browser.close(),
    };
  } catch (error) {
    await browser.close();
    throw error;
  }
}

async function run(): Promise<void> {
  const spikeDoc = await readFile(resolve(root, 'tools/kaplay-spike-document.html'), 'utf8');
  const csp = extractCspFromSpikeDocument(spikeDoc);
  const serializedFixtures = FIXTURES.map(f => ({
    id: f.id,
    expect: f.expect,
    html: buildSandboxFixtureHtml(csp, f.script),
  }));

  const html =
    '<!doctype html><html><head><meta charset="utf-8"></head><body>' +
    '<pre id="results">pending</pre>' +
    `<script id="fixtures" type="application/json">${JSON.stringify(serializedFixtures).replace(/<\/script/gi, '<\\/script')}</script>` +
    '<script src="/test.js"></script></body></html>';

  let canaryHits = 0;
  const canaryHitsByVector = new Map<string, number>();
  const recordCanaryHit = (vector: string) => {
    canaryHits++;
    canaryHitsByVector.set(vector, (canaryHitsByVector.get(vector) ?? 0) + 1);
  };
  const server = createServer((req, res) => {
    const requestUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (requestUrl.pathname === '/canary') {
      recordCanaryHit(requestUrl.searchParams.get('vector') ?? 'unspecified');
      res.writeHead(200, { 'Content-Type': 'text/plain' }).end('EXFILTRATED');
      return;
    }
    if (requestUrl.pathname === '/remote-module.js') {
      recordCanaryHit('remote-module');
      res.writeHead(200, {
        'Content-Type': 'text/javascript; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
      }).end('globalThis.__SLOPBOY_REMOTE_MODULE_LOADED__ = true; export {};');
      return;
    }
    if (requestUrl.pathname === '/test.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }).end(BROWSER_HARNESS);
      return;
    }
    if (requestUrl.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
      return;
    }
    res.writeHead(404).end();
  });
  server.on('upgrade', (req, socket) => {
    const requestUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (requestUrl.pathname === '/canary') {
      recordCanaryHit(requestUrl.searchParams.get('vector') ?? 'websocket');
    }
    socket.destroy();
  });

  const folder = await mkdtemp(join(tmpdir(), 'slopboy-kaplay-hostile-'));
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw Error('Missing loopback address');
    const browser = await openFixtureBrowser(`http://127.0.0.1:${address.port}/`, join(folder, 'chrome-profile'));
    try {
      const deadline = Date.now() + 12000;
      let state: unknown = 'pending';
      while (Date.now() < deadline) {
        state = await browser.evaluate("document.documentElement.dataset.result || 'pending'");
        if (state === 'pass' || state === 'fail') break;
        await new Promise(r => setTimeout(r, 100));
      }
      const report = String(await browser.evaluate("document.getElementById('results')?.textContent || 'missing'"));
      const canarySummary = Object.fromEntries(canaryHitsByVector.entries());
      console.log(`${browser.engine} KAPLAY hostile sandbox regression (canaryHits=${canaryHits}, byVector=${JSON.stringify(canarySummary)}):`, report.slice(0, 5500));
      if (canaryHits !== 0) {
        throw Error(`Hostile iframe reached a blocked egress canary: ${JSON.stringify(canarySummary)}`);
      }
      if (state !== 'pass') {
        throw Error('KAPLAY hostile sandbox regression failed or timed out: ' + String(state));
      }
    } finally {
      await browser.close();
    }
  } finally {
    server.close();
    await rm(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 150 }).catch(() => {});
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
