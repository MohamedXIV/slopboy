/**
 * Stateless per-request Slopboy MCP Server built on the official MCP TypeScript SDK.
 * Exposes all versioned device/engine discovery tools, validation, account identity,
 * and grant-bound delegated game draft creation.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  listSupportedEngines,
  getEngineCapabilities,
  recommendEngine,
  getGameTemplate,
  validateGameSource,
  PRIVATE_SOURCE_TEMPLATE,
  UUID_PATTERN,
  getEngineRegistry,
  type CartridgeManifestV2,
} from '../../packages/cartridge/src/index.ts';
import {
  V2_DEVICE_1000,
  getV2HardwareProfile,
  listV2HardwareProfiles,
} from '../../packages/hardware/src/v2.ts';
import {
  MCP_SERVER_INFO,
  processVerifiedDraftCall,
} from '../../packages/mcp/src/index.ts';
import {
  verifiedDelegationIdentity,
  type VerifiedDelegationIdentity,
} from '../../apps/web/server/mcp-delegation-identity.ts';
import type { McpDelegationStore } from './store.ts';

const SOURCE_LIMIT_BYTES = 64 * 1024;
const MCP_TOOL_CONTRACT_VERSION = '1.2.0';

const engineIds = getEngineRegistry().map((engine) => engine.id) as [string, ...string[]];
const deviceProfileIds = listV2HardwareProfiles().map((profile) => profile.id) as [
  string,
  ...string[],
];

const readOnlyAnnotations = Object.freeze({
  readOnlyHint: true,
  destructiveHint: false,
  openWorldHint: false,
});

function textResult(data: unknown) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

export interface VerifiedCallerInput {
  readonly sub: unknown;
  readonly clientId?: unknown;
  readonly expiresAt?: unknown;
}

export interface CreateSlopboyMcpServerOptions {
  readonly caller: VerifiedCallerInput;
  readonly delegation: McpDelegationStore;
  readonly now?: () => number;
}

/**
 * Instantiates a fresh stateless McpServer scoped strictly to the verified OAuth caller.
 * Never reads owner identity from tool arguments.
 */
export function createSlopboyMcpServer(options: CreateSlopboyMcpServerOptions): McpServer {
  const { caller, delegation } = options;
  const now = options.now ?? Date.now;
  const server = new McpServer(MCP_SERVER_INFO);

  const meta = { 'slopboy.dev/contractVersion': MCP_TOOL_CONTRACT_VERSION };

  const resolveVerifiedContext = (): VerifiedDelegationIdentity | null =>
    verifiedDelegationIdentity(caller, delegation.issuer, delegation.resource, now());

  server.registerTool(
    'list_supported_devices',
    {
      description:
        'Lists active Slopboy hardware profiles with exact IDs, revisions, logical display limits and physical inputs. Call before choosing a target; concepts are excluded.',
      inputSchema: z.strictObject({}),
      annotations: readOnlyAnnotations,
      _meta: meta,
    },
    async () => textResult(listV2HardwareProfiles()),
  );

  server.registerTool(
    'get_device_specs',
    {
      description:
        'Returns the canonical hardware profile for a selected active device. Use its display and controls when choosing an engine and authoring a cartridge.',
      inputSchema: z.strictObject({
        deviceProfile: z.enum(deviceProfileIds).describe('Target device profile'),
      }),
      annotations: readOnlyAnnotations,
      _meta: meta,
    },
    async ({ deviceProfile }) => {
      const profile = getV2HardwareProfile(deviceProfile);
      if (!profile) {
        return textResult({ ok: false, error: 'UNREGISTERED_DEVICE_PROFILE' });
      }
      return textResult(profile);
    },
  );

  server.registerTool(
    'list_supported_engines',
    {
      description:
        'Lists all approved and candidate Slopboy game engines, pinned versions, capabilities, and virtual hardware display specifications.',
      inputSchema: z.strictObject({
        deviceProfile: z
          .enum(deviceProfileIds)
          .default(V2_DEVICE_1000.id)
          .optional()
          .describe('Target device profile'),
      }),
      annotations: readOnlyAnnotations,
      _meta: meta,
    },
    async ({ deviceProfile }) => textResult(listSupportedEngines({ deviceProfile })),
  );

  server.registerTool(
    'get_engine_capabilities',
    {
      description:
        'Retrieves allowed imports, forbidden APIs, hardware constraints, and entrypoint guidelines for a specific engine.',
      inputSchema: z.strictObject({
        engineId: z.enum(engineIds).describe('Engine identifier from the Slopboy registry'),
        deviceProfile: z
          .enum(deviceProfileIds)
          .default(V2_DEVICE_1000.id)
          .optional()
          .describe('Target device profile'),
      }),
      annotations: readOnlyAnnotations,
      _meta: meta,
    },
    async ({ engineId, deviceProfile }) =>
      textResult(getEngineCapabilities({ engineId, deviceProfile })),
  );

  server.registerTool(
    'recommend_engine',
    {
      description:
        'Recommends an approved game engine and architecture based on the user prompt, gameplay genre, or mechanics.',
      inputSchema: z.strictObject({
        prompt: z
          .string()
          .max(4000)
          .regex(/\S/)
          .describe('User prompt or game genre description'),
      }),
      annotations: readOnlyAnnotations,
      _meta: meta,
    },
    async ({ prompt }) => textResult(recommendEngine(prompt)),
  );

  server.registerTool(
    'get_game_template',
    {
      description:
        'Generates a complete, typed, and validated starter cartridge project with manifest, entrypoint source, and controls.',
      inputSchema: z.strictObject({
        engineId: z.enum(engineIds).describe('Engine identifier from the Slopboy registry'),
        title: z.string().max(80).regex(/\S/).optional().describe('Game title (1 to 80 characters)'),
        deviceProfile: z
          .enum(deviceProfileIds)
          .default(V2_DEVICE_1000.id)
          .optional()
          .describe('Target device profile'),
      }),
      annotations: readOnlyAnnotations,
      _meta: meta,
    },
    async ({ engineId, title, deviceProfile }) =>
      textResult(getGameTemplate({ engineId, title, deviceProfile })),
  );

  server.registerTool(
    'validate_game_source',
    {
      description:
        'Validates cartridge TypeScript/JavaScript source code and manifest against Slopboy security rules, returning structured, actionable diagnostics for self-correction.',
      inputSchema: z.strictObject({
        engineId: z.enum(engineIds).describe('Engine identifier from the Slopboy registry'),
        sourceCode: z
          .string()
          .refine((val) => Buffer.byteLength(val, 'utf8') <= SOURCE_LIMIT_BYTES, {
            message: 'sourceCode exceeds 64 KiB UTF-8 limit',
          })
          .describe('Complete TypeScript or JavaScript entrypoint (at most 64 KiB in UTF-8)'),
        manifest: z
          .record(z.string(), z.unknown())
          .optional()
          .describe('Optional manifest.json object. Manifest problems are returned as diagnostics.'),
      }),
      annotations: readOnlyAnnotations,
      _meta: meta,
    },
    async ({ engineId, sourceCode, manifest }) =>
      textResult(
        validateGameSource({
          engineId,
          sourceCode,
          manifest: manifest as Partial<CartridgeManifestV2> | undefined,
        }),
      ),
  );

  server.registerTool(
    'get_connected_account',
    {
      description: 'Returns the authorized Slopboy account ID from the verified OAuth token. Read only.',
      inputSchema: z.strictObject({}),
      annotations: readOnlyAnnotations,
      _meta: meta,
    },
    async () => {
      if (typeof caller.sub !== 'string' || !caller.sub.trim()) {
        return textResult({ ok: false, error: 'FORBIDDEN' });
      }
      return textResult({ accountId: caller.sub });
    },
  );

  server.registerTool(
    'request_game_creation_permission',
    {
      description:
        'Request human approval to create private game drafts. This does not grant access. Ask the user to open the returned Slopboy dashboard and approve before trying creation.',
      inputSchema: z.strictObject({}),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      _meta: meta,
    },
    async () => {
      const ctx = resolveVerifiedContext();
      if (!ctx) return textResult({ ok: false, error: 'FORBIDDEN' });
      try {
        return textResult(await delegation.requestPermission(ctx));
      } catch {
        return textResult({ ok: false, error: 'PRIVATE_STORAGE_UNAVAILABLE' });
      }
    },
  );

  server.registerTool(
    'create_game_draft',
    {
      description:
        'Save validated private KAPLAY source for the connected account, after explicit creation permission. If permission is missing, request it and wait for the human. Reuse submissionId for retries. Not a build or playable preview.',
      inputSchema: z.strictObject({
        engineId: z
          .literal(PRIVATE_SOURCE_TEMPLATE.id)
          .describe('Maintained private source engine identifier'),
        title: z.string().max(80).regex(/\S/).describe('Game title (1 to 80 characters)'),
        sourceCode: z
          .string()
          .refine((val) => Buffer.byteLength(val, 'utf8') <= SOURCE_LIMIT_BYTES, {
            message: 'sourceCode exceeds 64 KiB UTF-8 limit',
          })
          .describe('Complete TypeScript or JavaScript entrypoint (at most 64 KiB in UTF-8)'),
        deviceProfile: z.enum(deviceProfileIds).describe('Target device profile'),
        deviceRevision: z
          .string()
          .max(80)
          .describe('Exact revision returned by get_device_specs'),
        submissionId: z
          .string()
          .max(36)
          .regex(UUID_PATTERN)
          .describe('UUID idempotency key for this creation. Reuse the exact key and payload when retrying.'),
        language: z
          .enum(['typescript', 'javascript'])
          .describe('Language of the complete game entrypoint.'),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      _meta: meta,
    },
    async (args) => {
      const ctx = resolveVerifiedContext();
      if (!ctx) return textResult({ ok: false, error: 'FORBIDDEN' });
      try {
        const writer = await delegation.resolveWriter(ctx);
        if (!writer) {
          return textResult({
            ok: false,
            error: 'CREATION_PERMISSION_REQUIRED',
            approvalUrl: delegation.approvalUrl,
            message: 'Call request_game_creation_permission, then wait for explicit human approval.',
          });
        }
        const rpcResponse = await processVerifiedDraftCall(null, args, ctx.subjectId, writer);
        if (rpcResponse.error) {
          return textResult({
            ok: false,
            error: 'INVALID_TOOL_ARGUMENTS',
            message: rpcResponse.error.message,
          });
        }
        return rpcResponse.result as { content: { type: 'text'; text: string }[] };
      } catch {
        return textResult({ ok: false, error: 'PRIVATE_STORAGE_UNAVAILABLE' });
      }
    },
  );

  return server;
}
