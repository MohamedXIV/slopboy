/**
 * Runtime configuration for the Slopboy Remote MCP Neon Function.
 * Fails closed whenever required HTTPS issuer or resource URLs are missing or invalid.
 */

export interface McpFunctionConfig {
  /** Neon Managed Better Auth issuer base URL (no trailing slash). */
  readonly issuer: string;
  /** Exact canonical HTTPS URL of this Function's /mcp endpoint. */
  readonly resource: string;
  /** Origin hosting the Slopboy Connected Apps approval dashboard. */
  readonly approvalOrigin: string;
  /** OAuth scopes advertised in RFC 9728 Protected Resource Metadata. */
  readonly scopesSupported: readonly string[];
}

export const MCP_REQUIRED_SCOPE = 'openid';
export const MCP_SUPPORTED_SCOPES = Object.freeze(['openid', 'offline_access'] as const);
export const MCP_SUPPORTED_PROTOCOL_VERSIONS = Object.freeze([
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
] as const);
export const MCP_MAX_REQUEST_BYTES = 400_000;

export function parseStrictHttpsUrl(value: string | undefined): URL | null {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || !URL.canParse(trimmed)) return null;
  const url = new URL(trimmed);
  if (
    url.protocol !== 'https:' ||
    url.username !== '' ||
    url.password !== '' ||
    url.search !== '' ||
    url.hash !== ''
  ) {
    return null;
  }
  return url;
}

/**
 * Reads and validates Function configuration from process.env (or an injected env map for tests).
 * Prefers explicit MCP_OAUTH_ISSUER and falls back to Neon-injected NEON_AUTH_BASE_URL.
 */
export function readMcpFunctionConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): McpFunctionConfig {
  const issuerUrl = parseStrictHttpsUrl(env.MCP_OAUTH_ISSUER ?? env.NEON_AUTH_BASE_URL);
  if (!issuerUrl) {
    throw new Error('MCP_CONFIG_INVALID_ISSUER');
  }

  const resourceUrl = parseStrictHttpsUrl(env.MCP_OAUTH_RESOURCE);
  if (!resourceUrl || resourceUrl.pathname !== '/mcp') {
    throw new Error('MCP_CONFIG_INVALID_RESOURCE');
  }

  const approvalRaw = env.MCP_APPROVAL_ORIGIN?.trim();
  let approvalOrigin = resourceUrl.origin;
  if (approvalRaw) {
    const approvalUrl = parseStrictHttpsUrl(approvalRaw);
    if (!approvalUrl) {
      throw new Error('MCP_CONFIG_INVALID_APPROVAL_ORIGIN');
    }
    approvalOrigin = approvalUrl.origin;
  }

  return Object.freeze({
    issuer: issuerUrl.href.replace(/\/$/, ''),
    resource: resourceUrl.href,
    approvalOrigin,
    scopesSupported: MCP_SUPPORTED_SCOPES,
  });
}

export function isSupportedProtocolVersion(version: unknown): boolean {
  return (
    typeof version === 'string' &&
    (MCP_SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(version)
  );
}

/**
 * Remote MCP connector backends usually omit Origin. If a caller supplies one,
 * require it to match the Function's own origin (or the configured approval origin).
 */
export function isAllowedRequestOrigin(
  originHeader: string | null,
  resourceOrigin: string,
): boolean {
  if (originHeader === null) return true;
  return originHeader === resourceOrigin;
}
