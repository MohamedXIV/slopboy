/**
 * Slopboy Remote MCP Server.
 *
 * Implements the Model Context Protocol (MCP) specification over Streamable HTTP.
 * Serves both ChatGPT Plugins and Claude Remote MCP Connectors through a single unified contract:
 * - Public Discovery Tools: list_supported_engines, get_engine_capabilities, recommend_engine, get_game_template, validate_game_source.
 * - Privileged Mutation Tools: create_game_draft.
 * - Enforces OAuth 2.1 authentication and resource audience verification.
 * - Binds game draft ownership strictly to the authenticated subject (sub); NEVER trusts caller-supplied user IDs.
 */

import { createHash } from 'node:crypto';
import {
  listSupportedEngines,
  getEngineCapabilities,
  recommendEngine,
  getGameTemplate,
  validateGameSource,
  inspectPrivateSource,
  PRIVATE_SOURCE_TEMPLATE,
  UUID_PATTERN,
  getEngineRegistry,
  type CartridgeManifestV2,
} from '@slopboy/cartridge';
import { V2_DEVICE_1000, getV2HardwareProfile, listV2HardwareProfiles } from '@slopboy/hardware/v2';
import {
  verifyAccessToken,
  type TokenVerificationOptions,
  type AuthSubject,
} from './oauth-verifier.ts';

export const MCP_PROTOCOL_VERSION = '2024-11-05';
export const MCP_SERVER_INFO = Object.freeze({
  name: 'slopboy-remote-mcp',
  version: '0.1.0',
});

const MCP_TOOL_CONTRACT_VERSION = '1.2.0';
const SOURCE_LIMIT_BYTES = 64 * 1024;

type ToolProperty =
  | {
      readonly type: 'string';
      readonly description: string;
      readonly enum?: readonly string[];
      readonly default?: string;
      readonly maxLength?: number;
      readonly pattern?: string;
    }
  | { readonly type: 'object'; readonly description: string };

interface ToolInputSchema {
  readonly type: 'object';
  readonly properties: Readonly<Record<string, ToolProperty>>;
  readonly required?: readonly string[];
  readonly additionalProperties: false;
}

export interface McpToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: ToolInputSchema;
  readonly requiresScope?: string;
}

const engineId = {
  type: 'string',
  description: 'Engine identifier from the Slopboy registry',
  enum: getEngineRegistry().map(engine => engine.id),
} as const;
const deviceProfile = {
  type: 'string',
  description: 'Target device profile',
  enum: listV2HardwareProfiles().map(profile => profile.id),
  default: V2_DEVICE_1000.id,
} as const;
const title = {
  type: 'string',
  description: 'Game title (1 to 80 characters)',
  maxLength: 80,
  pattern: '\\S',
} as const;
const sourceCode = {
  type: 'string',
  description: 'Complete TypeScript or JavaScript entrypoint (at most 64 KiB in UTF-8)',
  maxLength: SOURCE_LIMIT_BYTES,
} as const;

const submissionId = {
  type: 'string',
  description: 'UUID idempotency key for this creation. Reuse the exact key and payload when retrying.',
  pattern: UUID_PATTERN.source,
  maxLength: 36,
} as const;
const gameIdProperty = {
  type: 'string',
  description: 'Optional existing owned game UUID to save a new revision (cross-client continuation). Omit to create a new private game.',
  pattern: UUID_PATTERN.source,
  maxLength: 36,
} as const;
const sourceLanguage = {
  type: 'string',
  description: 'Language of the complete game entrypoint.',
  enum: ['typescript', 'javascript'],
} as const;

export const MCP_TOOLS = Object.freeze<McpToolDefinition[]>([
  {
    name: 'list_supported_devices',
    description: 'Lists active Slopboy hardware profiles with exact IDs, revisions, logical display limits and physical inputs. Call before choosing a target; concepts are excluded. Hardware availability does not imply engine or preview readiness.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {},
    },
  },
  {
    name: 'get_device_specs',
    description: 'Returns the canonical hardware profile for a selected active device. Use its display and controls when choosing an engine and authoring a cartridge.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: { deviceProfile },
      required: ['deviceProfile'],
    },
  },
  {
    name: 'list_supported_engines',
    description: 'Lists all approved and candidate Slopboy game engines, pinned versions, capabilities, and virtual hardware display specifications.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: { deviceProfile },
    },
  },
  {
    name: 'get_engine_capabilities',
    description: 'Retrieves allowed imports, forbidden APIs, hardware constraints, and entrypoint guidelines for a specific engine.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: { engineId, deviceProfile },
      required: ['engineId'],
    },
  },
  {
    name: 'recommend_engine',
    description: 'Recommends an approved game engine and architecture based on the user prompt, gameplay genre, or mechanics.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        prompt: {
          type: 'string',
          description: 'User prompt or game genre description',
          maxLength: 4000,
          pattern: '\\S',
        },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'get_game_template',
    description: 'Generates a complete, typed, and validated starter cartridge project with manifest, entrypoint source, and controls.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: { engineId, title, deviceProfile },
      required: ['engineId'],
    },
  },
  {
    name: 'validate_game_source',
    description: 'Validates cartridge TypeScript/JavaScript source code and manifest against Slopboy security rules, returning structured, actionable diagnostics for self-correction.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        engineId,
        sourceCode,
        manifest: {
          type: 'object',
          description: 'Optional manifest.json object. Manifest problems are returned as diagnostics.',
        },
      },
      required: ['engineId', 'sourceCode'],
    },
  },
  {
    name: 'create_game_draft',
    description: 'Saves a validated private source draft (or a new revision on an existing owned game via gameId), not a playable game. Requires mcp:write and a verified account. Use the maintained device and KAPLAY template; reuse submissionId on retries. Never accepts user IDs.',
    requiresScope: 'mcp:write',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        engineId: {...engineId, enum: [PRIVATE_SOURCE_TEMPLATE.id]},
        title, sourceCode, deviceProfile,
        deviceRevision: {type: 'string', description: 'Exact revision returned by get_device_specs', maxLength: 80},
        submissionId, language: sourceLanguage,
        gameId: gameIdProperty,
      },
      required: ['engineId', 'title', 'sourceCode', 'deviceProfile', 'deviceRevision', 'submissionId', 'language'],
    },
  },
]);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalidArgument(schema: ToolInputSchema, args: Record<string, unknown>): string | undefined {
  for (const key of schema.required ?? []) {
    if (!Object.hasOwn(args, key)) return key;
  }

  for (const [key, value] of Object.entries(args)) {
    if (!Object.hasOwn(schema.properties, key)) return 'arguments';
    const property = schema.properties[key];
    if (property.type === 'object') {
      if (!isObject(value)) return key;
      continue;
    }

    if (typeof value !== 'string') return key;
    if (property.enum && !property.enum.includes(value)) return key;
    if (property.pattern && !new RegExp(property.pattern).test(value)) return key;
    if (key === 'sourceCode' && Buffer.byteLength(value, 'utf8') > SOURCE_LIMIT_BYTES) return key;
    if (property.maxLength !== undefined && value.length > property.maxLength &&
        Array.from(value).length > property.maxLength) return key;
  }
}

function invalidArguments(id: JsonRpcRequest['id'], field: string): JsonRpcResponse {
  return {
    jsonrpc: '2.0',
    id,
    error: {
      code: -32602,
      message: 'Tool arguments do not match the input schema',
      data: { code: 'INVALID_TOOL_ARGUMENTS', field },
    },
  };
}

function draftUnavailable() {
  return Object.assign(new Error('Draft creation requires authenticated persistence'), {
    status: 503,
    code: -32003,
  });
}

export interface DraftSaveRequest {
  readonly ownerId: string;
  readonly gameId?: string;
  readonly title: string;
  readonly engineId: string;
  readonly engineVersion: string;
  readonly deviceProfile: string;
  readonly deviceRevision: string;
  readonly submissionId: string;
  readonly language: 'typescript' | 'javascript';
  readonly sourceCode: string;
}
export type DraftSaveReceipt =
  | {readonly ok: true; readonly gameId: string; readonly revisionId: string; readonly checksum: string}
  | {readonly ok: false; readonly error: 'SOURCE_QUOTA' | 'SUBMISSION_CONFLICT' | 'FORBIDDEN' | 'PRIVATE_STORAGE_UNAVAILABLE' | 'INVALID_METADATA' | 'INVALID_SUBMISSION' | 'VALIDATION_FAILED' | 'NOT_FOUND'};

export interface McpServerOptions {
  readonly authConfig?: TokenVerificationOptions;
  readonly onSaveDraft?: (draft: DraftSaveRequest) => Promise<DraftSaveReceipt>;
}

export interface JsonRpcRequest {
  readonly jsonrpc: '2.0';
  readonly id?: string | number | null;
  readonly method: string;
  readonly params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  readonly jsonrpc: '2.0';
  readonly id?: string | number | null;
  readonly result?: unknown;
  readonly error?: {
    readonly code: number;
    readonly message: string;
    readonly data?: unknown;
  };
}

export interface McpHttpRequest {
  readonly method: string;
  readonly headers: Record<string, string | undefined>;
  readonly body: string | unknown;
}

export interface McpHttpResponse {
  readonly status: number;
  readonly headers: Record<string, string>;
  readonly body: string;
}

export async function handleMcpHttpRequest(
  req: McpHttpRequest,
  options: McpServerOptions
): Promise<McpHttpResponse> {
  const jsonHeaders = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  };

  if (req.method === 'OPTIONS') {
    return { status: 204, headers: jsonHeaders, body: '' };
  }

  if (req.method === 'GET') {
    // Health / Server Info
    return {
      status: 200,
      headers: jsonHeaders,
      body: JSON.stringify({
        status: 'ok',
        server: MCP_SERVER_INFO,
        protocolVersion: MCP_PROTOCOL_VERSION,
        endpoints: {
          mcp: '/api/mcp',
          protectedResourceMetadata: '/.well-known/oauth-protected-resource',
        },
      }),
    };
  }

  if (req.method !== 'POST') {
    return {
      status: 405,
      headers: { ...jsonHeaders, Allow: 'GET, POST, OPTIONS' },
      body: JSON.stringify({ error: 'Method Not Allowed' }),
    };
  }

  let jsonRpc: JsonRpcRequest;
  try {
    jsonRpc = typeof req.body === 'string' ? JSON.parse(req.body) : req.body as JsonRpcRequest;
  } catch {
    return {
      status: 400,
      headers: jsonHeaders,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error: invalid JSON' },
      }),
    };
  }

  if (!jsonRpc || jsonRpc.jsonrpc !== '2.0' || !jsonRpc.method) {
    return {
      status: 400,
      headers: jsonHeaders,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: jsonRpc?.id ?? null,
        error: { code: -32600, message: 'Invalid Request: jsonrpc 2.0 and method required' },
      }),
    };
  }

  const authHeader = req.headers['authorization'] || req.headers['Authorization'];

  try {
    const result = await processJsonRpc(jsonRpc, authHeader, options);
    return {
      status: 200,
      headers: jsonHeaders,
      body: JSON.stringify(result),
    };
  } catch (err: unknown) {
    const errorRecord = err as {
      status?: number;
      code?: number;
      message?: string;
      wwwAuthenticate?: string;
    };
    const status = errorRecord.status || 500;
    const responseHeaders: Record<string, string> = { ...jsonHeaders };
    if (errorRecord.wwwAuthenticate) {
      responseHeaders['WWW-Authenticate'] = errorRecord.wwwAuthenticate;
    }

    return {
      status,
      headers: responseHeaders,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: jsonRpc.id ?? null,
        error: {
          code: errorRecord.code || -32603,
          message: status === 503
            ? 'Tool unavailable'
            : status >= 500 ? 'Internal error' : (errorRecord.message || 'Internal error'),
          data: { code: status === 503 ? 'TOOL_UNAVAILABLE'
            : status === 401 ? 'AUTH_REQUIRED'
            : status === 403 ? 'INSUFFICIENT_SCOPE'
            : 'INTERNAL_ERROR' },
        },
      }),
    };
  }
}

export async function processJsonRpc(
  req: JsonRpcRequest,
  authHeader: string | undefined,
  options: McpServerOptions
): Promise<JsonRpcResponse> {
  const { id, method, params } = req;

  switch (method) {
    case 'initialize': {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: {
            tools: {
              listChanged: false,
            },
          },
          serverInfo: MCP_SERVER_INFO,
        },
      };
    }

    case 'ping': {
      return { jsonrpc: '2.0', id, result: {} };
    }

    case 'tools/list': {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          tools: MCP_TOOLS.filter(t => !t.requiresScope || (options.authConfig && options.onSaveDraft)).map(t => ({
            name: t.name,
            description: t.description,
            inputSchema: t.inputSchema,
            _meta: { 'slopboy.dev/contractVersion': MCP_TOOL_CONTRACT_VERSION },
          })),
        },
      };
    }

    case 'tools/call': {
      if (!isObject(params) || typeof params.name !== 'string' || !params.name) {
        return invalidArguments(id, 'name');
      }

      const toolName = params.name;
      const toolDef = MCP_TOOLS.find(t => t.name === toolName);

      if (!toolDef) {
        return {
          jsonrpc: '2.0',
          id,
          error: {
            code: -32601,
            message: 'Tool not found',
            data: { code: 'TOOL_NOT_FOUND' },
          },
        };
      }

      // Check if tool requires authorization
      let subject: AuthSubject | undefined = undefined;
      if (toolDef.requiresScope) {
        if (!options.authConfig) throw draftUnavailable();

        const authResult = verifyAccessToken(authHeader, {
          ...options.authConfig,
          requiredScope: toolDef.requiresScope,
        });

        if (!authResult.ok || !authResult.subject) {
          const authError: any = new Error(authResult.error?.errorDescription || 'Unauthorized');
          authError.status = authResult.error?.status || 401;
          authError.code = authResult.error?.status === 403 ? -32003 : -32001;
          authError.wwwAuthenticate = authResult.error?.wwwAuthenticate;
          throw authError;
        }

        subject = authResult.subject;
      }

      if (toolDef.requiresScope && !options.onSaveDraft) throw draftUnavailable();

      const toolArgs = params.arguments === undefined ? {} : params.arguments;
      if (!isObject(toolArgs)) return invalidArguments(id, 'arguments');

      const field = invalidArgument(toolDef.inputSchema, toolArgs);
      if (field) return invalidArguments(id, field);

      const callResult = await executeTool(toolName, toolArgs, subject, options);

      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [
            {
              type: 'text',
              text: typeof callResult === 'string' ? callResult : JSON.stringify(callResult, null, 2),
            },
          ],
        },
      };
    }

    default:
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: "${method}"` },
      };
  }
}

/** Internal server adapter only. The transport has already verified the OAuth
 * subject and must supply a grant-bound writer, not the dashboard executor.
 * Keep the old HS256 HTTP lane separate; never synthesize mcp:write scopes. */
export async function processVerifiedDraftCall(
  id: JsonRpcRequest['id'], args: unknown, ownerId: string,
  writer: NonNullable<McpServerOptions['onSaveDraft']>,
): Promise<JsonRpcResponse> {
  if (!UUID_PATTERN.test(ownerId)) return {jsonrpc:'2.0',id,error:{code:-32003,message:'Verified account required'}};
  const tool = MCP_TOOLS.find(item => item.name === 'create_game_draft')!;
  const input = args === undefined ? {} : args;
  if (!isObject(input)) return invalidArguments(id,'arguments');
  const field=invalidArgument(tool.inputSchema,input);
  if (field) return invalidArguments(id,field);
  const result=await executeTool(tool.name,input,{userId:ownerId},{onSaveDraft:writer});
  return {jsonrpc:'2.0',id,result:{content:[{type:'text',text:JSON.stringify(result,null,2)}]}};
}

async function executeTool(
  name: string,
  args: Record<string, unknown>,
  subject: Pick<AuthSubject,'userId'> | undefined,
  options: McpServerOptions
): Promise<unknown> {
  switch (name) {
    case 'list_supported_devices':
      return listV2HardwareProfiles();

    case 'get_device_specs': {
      const profile = getV2HardwareProfile(String(args.deviceProfile));
      if (!profile) throw new Error('Unregistered device profile');
      return profile;
    }

    case 'list_supported_engines': {
      const deviceProfile = typeof args.deviceProfile === 'string' ? args.deviceProfile : undefined;
      return listSupportedEngines({ deviceProfile });
    }

    case 'get_engine_capabilities': {
      const engineId = String(args.engineId || '');
      const deviceProfile = typeof args.deviceProfile === 'string' ? args.deviceProfile : undefined;
      return getEngineCapabilities({ engineId, deviceProfile });
    }

    case 'recommend_engine': {
      const prompt = String(args.prompt || '');
      return recommendEngine(prompt);
    }

    case 'get_game_template': {
      const engineId = String(args.engineId || '');
      const title = typeof args.title === 'string' ? args.title : undefined;
      const deviceProfile = typeof args.deviceProfile === 'string' ? args.deviceProfile : undefined;
      return getGameTemplate({ engineId, title, deviceProfile });
    }

    case 'validate_game_source': {
      const engineId = String(args.engineId || '');
      const sourceCode = String(args.sourceCode || '');
      const manifest = args.manifest as Partial<CartridgeManifestV2> | undefined;
      return validateGameSource({ engineId, sourceCode, manifest });
    }

    case 'create_game_draft': {
      if (!subject) {
        throw new Error('create_game_draft requires authenticated subject');
      }

      const engineId = String(args.engineId || '');
      const title = typeof args.title === 'string' ? args.title.trim() : '';
      const sourceCode = typeof args.sourceCode === 'string' ? args.sourceCode : '';
      const targetGameId = typeof args.gameId === 'string' ? args.gameId : undefined;
      if (!options.onSaveDraft) throw draftUnavailable();

      const profile = getV2HardwareProfile(String(args.deviceProfile));
      if (!profile || profile.revision !== args.deviceRevision ||
          profile.id !== PRIVATE_SOURCE_TEMPLATE.deviceProfile ||
          profile.revision !== V2_DEVICE_1000.revision) {
        return {ok: false, error: 'UNSUPPORTED_DEVICE_REVISION'};
      }
      const language = args.language === 'javascript' ? 'javascript' : 'typescript';
      const content = inspectPrivateSource({
        engine: engineId, version: PRIVATE_SOURCE_TEMPLATE.version, language, source: sourceCode,
      });
      if (!content.ok) return {ok: false, error: 'VALIDATION_FAILED', diagnostics: content.diagnostics};

      const receipt = await options.onSaveDraft({
        ownerId: subject.userId,
        ...(targetGameId ? { gameId: targetGameId } : {}),
        title, engineId, engineVersion: PRIVATE_SOURCE_TEMPLATE.version,
        deviceProfile: profile.id, deviceRevision: profile.revision,
        submissionId: String(args.submissionId), language, sourceCode,
      });
      // Never synthesize IDs or claim a save without the storage receipt.
      if (!receipt || receipt.ok !== true) {
        const safeErrors = ['SOURCE_QUOTA', 'SUBMISSION_CONFLICT', 'FORBIDDEN', 'PRIVATE_STORAGE_UNAVAILABLE',
          'INVALID_METADATA', 'INVALID_SUBMISSION', 'VALIDATION_FAILED', 'NOT_FOUND'];
        return {ok: false, error: receipt?.ok === false && safeErrors.includes(receipt.error)
          ? receipt.error : 'PRIVATE_STORAGE_UNAVAILABLE'};
      }
      if (!UUID_PATTERN.test(receipt.gameId) || !UUID_PATTERN.test(receipt.revisionId) ||
          receipt.gameId === receipt.revisionId ||
          (targetGameId && receipt.gameId !== targetGameId) ||
          receipt.checksum !== createHash('sha256').update(sourceCode, 'utf8').digest('hex')) {
        return {ok: false, error: 'PRIVATE_STORAGE_UNAVAILABLE'};
      }
      return {
        ok: true,
        gameId: receipt.gameId,
        revisionId: receipt.revisionId,
        isContinuation: Boolean(targetGameId),
        checksum: receipt.checksum,
        ownerId: subject.userId,
        title,
        engine: {id: engineId, version: PRIVATE_SOURCE_TEMPLATE.version},
        deviceProfile: profile.id,
        deviceRevision: profile.revision,
        status: 'stored_validated',
        message: targetGameId
          ? 'New private revision saved on existing game. Build and safe preview are separate gates.'
          : 'Private source draft saved. Build and safe preview are separate gates.',
      };
    }

    default:
      throw new Error(`Unhandled tool: "${name}"`);
  }
}
