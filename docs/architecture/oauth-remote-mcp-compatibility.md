# OAuth and remote MCP compatibility

[Issue #28](https://github.com/MohamedXIV/slopboy/issues/28) tracks provider compatibility. The Preview-only endpoint uses the official `@neon/oauth` SDK. Live Gemini, ChatGPT and Claude OAuth acceptance remains open.

## What the spike verified

Run `pnpm exec node --experimental-strip-types --test tests/neon-oauth-compatibility.test.ts`. The test uses `@neon/oauth@0.3.0`, the Next.js SDK adapters, a loopback issuer with discovery and JWKS, and ephemeral Ed25519 keys. The protected handler returns the verified subject and client ID. It has no storage or mutation capability.

| Case | Observed SDK result |
| --- | --- |
| Bare and path-specific RFC 9728 metadata | `200` with the exact resource, issuer and advertised scopes |
| Missing bearer token | `401` with `WWW-Authenticate` and the path-specific `resource_metadata` URL |
| Signature and resource valid, `openid` present | `200` with the signed `sub` and `client_id` |
| Wrong audience, different issuer with the same signing key, expired token, missing subject, or bad signature | `401 invalid_token` |
| Neon-shaped `openid offline_access` grant on a route that requires `mcp:write` | `403 insufficient_scope` |
| Authorization server discovery unavailable | `503` |

The new `/api/mcp/dev` route serves the catalog tools and `get_connected_account` behind the SDK guard. The account tool returns the verified subject for comparison with the signed-in test account. Requests without a bearer token receive a challenge before tool execution. The route requires an expiry claim and `openid`. The existing public `/api/mcp` route is separate. The dev endpoint has no persistence callback or write permissions.

Loopback results cover the SDK adapter, JWT checks and tool dispatch. Provider consent, authorization code exchange, and connector behavior require separate live evidence.

## Managed Neon compatibility limits

- **Scopes.** Managed Better Auth documents a fixed scope set of `openid`, `profile`, `email`, and `offline_access`. Slopboy currently expects `mcp:write`. Accepting an OpenID profile scope for a game mutation would change the permission model. For writes, either choose a provider that issues the application scope or implement explicit Slopboy-side delegated consent and revocation tied to the verified issuer, subject, client and resource. Keep writes disabled until that decision and #29's ownership-aware storage are verified.
- **Resource and audience.** Use the exact stable HTTPS endpoint URL including `/api/mcp/dev` for the MCP resource, `aud`, and RFC 9728 metadata. Neon documents that clients must send `resource` with both authorization and token requests for JWT issuance. Set the issuer to the exact development branch's Neon Auth URL, including its path. Signing keys alone do not distinguish Neon branches.
- **Withdrawal and expiry.** Neon documents one-hour access JWTs and refresh-token rotation with `offline_access`. Removing the resource prevents new issuance but already-issued JWTs stay valid until expiry. Record both refresh behavior after disconnect and access behavior with the previously issued token. If immediate loss of write access is required, enforce a server-side active grant on every write or choose a provider that supports the required revocation semantics.
- **Sign-in and consent.** The provider requires the application to host both pages on a trusted domain. The existing dashboard login does not itself prove that signed OAuth continuation and an approval or denial work. Check how each connector registers, and verify the exact redirect and token endpoint authentication method. Neon documents `client_secret_basic` for confidential clients and PKCE for public clients.

[Neon OAuth provider guide](https://neon.com/docs/auth/guides/plugins/oauth-provider) · [Official SDK](https://www.npmjs.com/package/@neon/oauth/v/0.3.0) · [RFC 9728](https://www.rfc-editor.org/rfc/rfc9728)

## Live read-only acceptance

Use an authorized Neon Auth dev branch, a stable externally reachable Vercel Preview URL, hosted OAuth login and consent pages on a trusted domain, and access to private Gemini, ChatGPT and Claude connector settings. Set the Preview URL plus `/api/mcp/dev` as the dev provider's MCP resource. Configure these values on the OAuth preview branch only.

| Preview setting | Value |
| --- | --- |
| `MCP_DEV_OAUTH_ENABLED` | `1` |
| `MCP_DEV_OAUTH_ISSUER` | Exact Neon Auth development issuer, including its path |
| `MCP_DEV_OAUTH_RESOURCE` | Exact HTTPS Preview URL ending in `/api/mcp/dev` |

The route also requires Vercel's `VERCEL_ENV=preview`. The RFC 9728 metadata URL is `/.well-known/oauth-protected-resource/api/mcp/dev` on the same Preview. Configure the provider and redeploy the Preview before connecting any client. An unconfigured Preview returns `404`; a configured Preview challenges an anonymous discovery request with `401`. Avoid changing the URL between registration and testing.

### Hosted authorization pages

The OAuth-enabled Preview uses `/auth/sign-in` as the login page and `/auth/consent` as the consent page, both hosted on the same Preview origin. The sign-in form checks an existing Neon session on an OAuth request and uses the official `authClient.oauth2.continue({selected:true})` flow; a successful email/password login preserves the provider's signed OAuth query instead of redirecting to the dashboard. The consent page resolves the client with `oauth2.publicClient` and uses `oauth2.consent({accept})` for explicit Allow/Deny. The SDK handles callback navigation; the app does not manufacture OAuth redirect URLs. Both pages disallow framing with a `Content-Security-Policy` response header. `/auth/consent` is not available unless Preview OAuth and session configuration are explicitly enabled.

The Vercel variables and Neon trusted origin must be restricted to `feat/28-neon-oauth-compatibility` and the `slopboy-dev` Auth branch. No change to Production OAuth, no provisioned `mcp:write`, and no shared credentials are required. If a private connector needs browser login or consent, the account owner must complete it themselves; do not record raw tokens or session identifiers.

| Client | Registration and redirect to verify |
| --- | --- |
| Gemini | Use [Gemini Apps Developer Mode](https://developers.google.com/connected-apps/mcp/dev-mode/usage) or the custom connector UI where available. Verify its actual DCR/CIMD registration, exact redirect, resource and token exchange; do not infer compatibility from discovery alone. |
| ChatGPT | Check CIMD or the builder's supported registration mode. Use the exact redirect displayed for the private connector. OpenAI documents `https://chatgpt.com/connector/oauth/{callback_id}` for servers without its RFC 9207 issuer-identification support. |
| Claude | Verify automatic registration or use a managed client if needed. Anthropic documents `https://claude.ai/api/mcp/auth_callback` for a manually registered client. |

[OpenAI authentication guide](https://developers.openai.com/apps-sdk/build/auth) · [Anthropic custom connectors](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)

For each client, record the exact deployed commit and resource URL, discovered issuer and registration mode, the login and consent outcome, PKCE `S256`, and a successful protected read. Confirm its verified subject matches the intended dev dashboard account. Run the missing-token and wrong-audience cases against the same deployed protected handler using a controlled dev harness if the connector cannot send those requests. Record the OAuth refresh outcome, disconnect or grant withdrawal, and the remaining lifetime of any valid access JWT. Keep only redacted evidence and HTTP outcomes. Bearer tokens, refresh tokens, codes, client secrets and raw session IDs stay out of logs and issue comments.

| Live check | Gemini | ChatGPT | Claude |
| --- | --- | --- | --- |
| Client registration, consent, callback and PKCE | Pending | Pending | Pending |
| Authorized read tied to the dev dashboard subject | Pending | Pending | Pending |
| Deployed endpoint rejects missing and wrong-audience tokens | Pending | Pending | Pending |
| Refresh and disconnect or revocation behavior | Pending | Pending | Pending |

The preview negotiates the shared JSON-only tool subset over Streamable HTTP for
2025-11-25, 2025-06-18 and 2025-03-26. Unknown initialization versions fall
back to 2025-11-25; unsupported subsequent protocol headers return 400.
Foreign Origin headers and oversized bodies are rejected. This is not a claim
of complete protocol conformance or successful client registration. See
[Google MCP standards](https://developers.google.com/connected-apps/mcp/server-optimization)
and [MCP transport](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports).
Google snapshots tool schemas for registered apps; freeze/version production
endpoints before directory submission. The Preview catalog has no write tools.

This spike requires no database migration. To disable the dev route, remove its Preview enable flag and redeploy. Reverting the PR removes the route and its tests. [Issue #30](https://github.com/MohamedXIV/slopboy/issues/30) tracks the full private-draft flow after OAuth acceptance and write integration.


### Stable development origin and root discovery

The development resource is now `https://slopboy-dev.vercel.app/api/mcp/dev`,
with login and consent on that same origin. The Preview-only branch domain
follows new deployments. The root `/.well-known/oauth-protected-resource`
route delegates to the dev SDK metadata on that configured origin only;
other origins and Production retain their existing behavior. Both root and
path-specific documents must advertise the same exact resource and issuer.
Live Gemini account linking still requires acceptance testing. No write access
is enabled by these changes.
