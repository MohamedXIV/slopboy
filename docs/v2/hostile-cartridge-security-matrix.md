# Hostile Cartridge Sandbox & Cross-Browser Security Matrix (#4 / #33)

**Status:** Active security gate. `kaplay@3001.0.19` remains `experimental` until hosted Chromium + mobile WebKit acceptance is recorded and reviewed.

## Isolation Boundary Model

Untrusted game JavaScript never executes in the Slopboy app origin, Next.js server, Neon Functions, MCP server, or privileged CI.

1. **Opaque-origin iframe (`sandbox="allow-scripts"`, `referrerpolicy="no-referrer"`):**
   - `allow-same-origin`, `allow-top-navigation`, `allow-popups`, and `allow-forms` are never granted.
   - Sandbox HTML is fetched with `credentials: 'omit'`, `cache: 'no-store'`, `redirect: 'error'` and validated by `isVettedKaplaySandboxDocument()` before mounting via `srcdoc`.
2. **Strict Content Security Policy:**
   - `default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline'; connect-src 'none'; img-src data: blob:; font-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'; form-action 'none'; base-uri 'none'`
   - `'unsafe-eval'` is explicitly rejected by `isVettedKaplaySandboxDocument()`.
3. **Authenticated, Rate-Limited, Size-Limited Host Bridge (`KaplayEngineAdapter`):**
   - Every message must originate from `event.source === iframe.contentWindow` and `event.origin === 'null'`.
   - Every post-boot message must carry the per-session cryptographic UUID `key` and exact `scope`.
   - **Global message flood kill switch:** > 180 messages/sec (`KAPLAY_DEFAULT_MAX_MESSAGES_PER_SEC`) terminates and removes the iframe fail-closed.
   - **Invalid frame kill switch:** >= 5 consecutive invalid frames (`KAPLAY_DEFAULT_MAX_INVALID_FRAMES`) terminates and removes the iframe.
   - **Save & audio caps:** 8 KiB UTF-8 save budget (no null bytes), 250 ms save rate-limit, bounded procedural audio parameters + 25 ms audio rate-limit.
   - **Watchdogs:** Boot timeout (5 s default) and frame timeout (2.5 s default) terminate hung cartridges and remove the iframe from the DOM.
   - **Error hygiene:** Control characters are stripped and sandbox error reasons are truncated to 160 characters.

## Automated Repeatable Attack Fixtures

| Attack Vector | Unit Coverage (`tests/kaplay-hostile-sandbox.test.ts`) | Real Browser Smoke (`tools/kaplay-hostile-browser-smoke.ts`) |
| --- | --- | --- |
| Origin, cookie, DOM & `localStorage` escape | CSP & `allow-scripts` static invariant | `origin-cookie-dom-escape` (verifies `null` origin, canary cookie & host secret inaccessible) |
| Network exfiltration (`fetch` / XHR / WebSocket / `sendBeacon`) and remote module imports | `connect-src 'none'` and `script-src` policy invariants | `network-exfil-blocked` (verifies rejection plus 0 loopback canary / upgrade hits for each vector) |
| Worker spawn escape | `worker-src 'none'` mandatory check | `worker-spawn-blocked` |
| Top-level navigation & form submission | Sandbox omits `allow-top-navigation`; CSP `form-action 'none'` | `top-navigation-and-form-action-blocked` (host harness must survive and canary remain untouched) |
| Popup & clipboard access | No `allow-popups` | `popup-and-clipboard-blocked` |
| Channel / key / scope spoofing | Pre-boot, wrong-key, wrong-scope rejection | `spoofed-key-rejected` |
| Forged `ready` (`opaque: false`, wrong dims) | Fail-closed termination | `forged-opaque-false-terminated` (verifies iframe removed from DOM) |
| `postMessage` flood DoS & sibling isolation | Flood kills hostile session, sibling healthy | `message-flood-terminated` + `sibling-healthy-recovery` |
| Invalid frame shade flood & host recovery | Kill switch + fresh `HostSession` recovery | Covered via unit + `security:kaplay-host` |
| Save / audio payload abuse & flooding | Budget, null-byte, NaN/range & rate limits | Covered via unit suite |
| Infinite loop / hung boot or frame | Boot & frame watchdogs | Covered via unit + `security:browser` (v1) |

## Cross-Browser & Multi-Framework Gate

| Engine | Registry Status | Chromium CI Gate | WebKit / Mobile Gate |
| --- | --- | --- | --- |
| `pixel-v1` | `compatibility` | `npm run security:browser` (automated) | `PLAYWRIGHT_MODULE=... npm run security:browser` |
| `kaplay@3001.0.19` | `experimental` | `npm run security:kaplay-host` + `npm run security:kaplay-hostile` (runnable locally / CI) | `PLAYWRIGHT_MODULE=... npm run security:kaplay-hostile` + hosted iOS Safari / Android Chrome verification required before `approved` |
| `phaser@4.2.1` | `planned` | Not started (#47) | Must run full matrix independently |
| `pixi@8.21.0` | `planned` | Not started (#48) | Must run full matrix independently |

## Residual Risks & Honest Limitations

1. **No hard JS memory or CPU quota in browsers:** Browsers do not expose hard per-iframe heap caps to web apps. An allocation bomb can crash the renderer process; process isolation (Site Isolation / separate game origin for public releases) is required so the main app tab recovers cleanly.
2. **Main-thread infinite loop vs. same-process iframe:** In Chromium/WebKit without cross-origin process isolation (`srcdoc` opaque origin may share a renderer process with the parent in some mobile browsers), a tight `while(true)` loop inside the iframe can starve the parent watchdog timer. Public untrusted uploads should therefore pair this adapter with a dedicated sandbox origin (e.g., separate game-content subdomain) when moving from owner-only preview to public library.
3. **Hidden/occluded iframe throttling & GPU readback:** Chromium throttles occluded WebGL iframes; the current adapter keeps a visible 160x144 source viewport without overlapping the indexed-color host canvas. Low-end mobile thermals and WebKit WebGL readback latency must be profiled on real devices before promoting `kaplay` to `approved`.

## Running Locally

```sh
npm run test
npm run security:browser
npm run security:kaplay-hostile
# Optional WebKit run when Playwright is installed:
PLAYWRIGHT_MODULE=/abs/path/to/playwright/index.mjs npm run security:kaplay-hostile
```
