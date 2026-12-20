/**
 * Module-scope pooled Postgres adapter for the Slopboy Remote MCP Neon Function.
 * Uses node-postgres (`pg`) with `attachDatabasePool` per Neon Functions runtime guidance.
 */

import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { attachDatabasePool } from '@neon/functions';
import { isGameUuid } from '../../packages/catalog/src/index.ts';
import type { DraftSaveReceipt, DraftSaveRequest } from '../../packages/mcp/src/index.ts';
import { createDelegatedMcpDraftWriter } from '../../apps/web/server/delegated-mcp-draft-writer.ts';
import type { SourceSaveCommand } from '../../apps/web/server/private-source-save.ts';
import type { VerifiedDelegationIdentity } from '../../apps/web/server/mcp-delegation-identity.ts';

export interface QueryResultLike {
  readonly rows: readonly Record<string, unknown>[];
}

export interface PgPoolLike {
  query(text: string, values?: readonly unknown[]): Promise<QueryResultLike>;
}

export type DelegatedPermissionOutcome =
  | {
      readonly ok: true;
      readonly status: 'approved' | 'pending';
      readonly approvalUrl: string;
      readonly message?: string;
    }
  | {
      readonly ok: false;
      readonly error: 'VERIFIED_ACCOUNT_REQUIRED' | 'PERMISSION_REQUEST_LIMIT' | 'FORBIDDEN';
      readonly approvalUrl?: string;
      readonly message?: string;
    };

export type DraftWriter = (draft: DraftSaveRequest) => Promise<DraftSaveReceipt>;

export interface McpDelegationStore {
  readonly issuer: string;
  readonly resource: string;
  readonly approvalUrl: string;
  readonly requestPermission: (
    identity: VerifiedDelegationIdentity,
  ) => Promise<DelegatedPermissionOutcome>;
  readonly resolveWriter: (identity: VerifiedDelegationIdentity) => Promise<DraftWriter | null>;
}

let sharedPool: Pool | undefined;

/**
 * Lazily creates one small pg Pool per isolate and attaches Neon's idle-disconnect guard.
 */
export function getDatabasePool(
  databaseUrl: string | undefined = process.env.DATABASE_URL,
): Pool {
  if (sharedPool) return sharedPool;
  if (!databaseUrl) {
    throw new Error('DATABASE_UNAVAILABLE');
  }
  const pool = new Pool({
    connectionString: databaseUrl,
    max: 5,
  });
  attachDatabasePool(pool);
  sharedPool = pool;
  return pool;
}

export interface CreateDelegationStoreOptions {
  readonly pool: PgPoolLike;
  readonly issuer: string;
  readonly resource: string;
  readonly approvalOrigin: string;
  readonly newUuid?: () => string;
  readonly now?: () => number;
}

/**
 * Builds the delegation store backed by parameterized Postgres queries matching
 * Slopboy's migration 017 tables and RPCs. Never trusts caller-supplied user IDs.
 */
export function createMcpDelegationStore(
  options: CreateDelegationStoreOptions,
): McpDelegationStore {
  const { pool, issuer, resource, approvalOrigin } = options;
  const newUuid = options.newUuid ?? randomUUID;
  const now = options.now ?? Date.now;
  const approvalUrl = new URL('/dashboard/connected-apps', approvalOrigin).href;

  const matchesBinding = (ctx: VerifiedDelegationIdentity): boolean =>
    ctx.issuer === issuer && ctx.resource === resource;

  async function resolveCreator(
    subjectId: string,
  ): Promise<{ readonly id: string; readonly emailVerified: boolean } | null> {
    if (!isGameUuid(subjectId)) return null;
    const { rows } = await pool.query(
      `SELECT u.id, a."emailVerified" AS verified
       FROM public.users u
       JOIN neon_auth."user" a ON a.id = u.id
       WHERE u.id = $1::uuid
         AND u.role <> 'system'
         AND a."emailVerified" IS TRUE
       LIMIT 1`,
      [subjectId],
    );
    const row = rows[0];
    return row?.id === subjectId && row.verified === true
      ? { id: subjectId, emailVerified: true }
      : null;
  }

  async function findActiveGrantId(ctx: VerifiedDelegationIdentity): Promise<string | null> {
    const { rows } = await pool.query(
      `SELECT g.id
       FROM public.mcp_create_grants g
       WHERE g.account_id = $1::uuid
         AND g.issuer = $2
         AND g.client_id = $3
         AND g.resource = $4
         AND g.revoked_at IS NULL
         AND g.expires_at > clock_timestamp()
       ORDER BY g.granted_at DESC
       LIMIT 1`,
      [ctx.subjectId, issuer, ctx.clientId, resource],
    );
    const grantId = rows[0]?.id;
    return typeof grantId === 'string' && isGameUuid(grantId) ? grantId : null;
  }

  async function findPendingRequestId(ctx: VerifiedDelegationIdentity): Promise<string | null> {
    const { rows } = await pool.query(
      `SELECT r.id
       FROM public.mcp_create_requests r
       WHERE r.account_id = $1::uuid
         AND r.issuer = $2
         AND r.client_id = $3
         AND r.resource = $4
         AND r.decided_at IS NULL
         AND r.expires_at > clock_timestamp()
       ORDER BY r.requested_at DESC
       LIMIT 1`,
      [ctx.subjectId, issuer, ctx.clientId, resource],
    );
    const reqId = rows[0]?.id;
    return typeof reqId === 'string' && isGameUuid(reqId) ? reqId : null;
  }

  async function executeDelegatedCreate(
    ctx: {
      readonly grantId: string;
      readonly subjectId: string;
      readonly issuer: string;
      readonly clientId: string;
      readonly resource: string;
      readonly expiresAtEpochSeconds: number;
    },
    command: SourceSaveCommand,
  ): Promise<unknown> {
    if (command.actorId !== ctx.subjectId || command.gameId !== null) {
      return { outcome: 'forbidden' };
    }
    const { rows } = await pool.query(
      `SELECT * FROM public.save_delegated_mcp_draft(
         $1::uuid, $2::uuid, $3, $4, $5, $6::timestamptz,
         $7::uuid, $8::uuid, $9::uuid, $10, $11::jsonb, $12::jsonb, $13, $14
       )`,
      [
        ctx.grantId,
        ctx.subjectId,
        ctx.issuer,
        ctx.clientId,
        ctx.resource,
        new Date(ctx.expiresAtEpochSeconds * 1000).toISOString(),
        command.newGameId,
        command.revisionId,
        command.submission,
        command.fingerprint,
        JSON.stringify(command.metadata),
        JSON.stringify(command.manifest),
        command.language,
        command.source,
      ],
    );
    return rows[0];
  }

  return {
    issuer,
    resource,
    approvalUrl,

    async requestPermission(ctx) {
      if (!matchesBinding(ctx)) {
        return { ok: false, error: 'FORBIDDEN' };
      }
      const creator = await resolveCreator(ctx.subjectId);
      if (!creator) {
        return {
          ok: false,
          error: 'VERIFIED_ACCOUNT_REQUIRED',
          approvalUrl,
          message: 'Sign in to the Slopboy dashboard and verify your email address first.',
        };
      }
      if (await findActiveGrantId(ctx)) {
        return { ok: true, status: 'approved', approvalUrl };
      }
      if (await findPendingRequestId(ctx)) {
        return {
          ok: true,
          status: 'pending',
          approvalUrl,
          message: 'The player must approve the request in Slopboy.',
        };
      }
      const { rows } = await pool.query(
        `SELECT public.request_mcp_create_permission(
           $1::uuid, $2::uuid, $3, $4, $5, $6::timestamptz
         ) AS outcome`,
        [
          newUuid(),
          ctx.subjectId,
          issuer,
          ctx.clientId,
          resource,
          new Date(ctx.expiresAtEpochSeconds * 1000).toISOString(),
        ],
      );
      const outcome = rows[0]?.outcome;
      if (outcome === 'pending') {
        return {
          ok: true,
          status: 'pending',
          approvalUrl,
          message: 'The player must approve the request in Slopboy.',
        };
      }
      return {
        ok: false,
        error: outcome === 'quota' ? 'PERMISSION_REQUEST_LIMIT' : 'FORBIDDEN',
      };
    },

    async resolveWriter(ctx) {
      if (!matchesBinding(ctx)) return null;
      const creator = await resolveCreator(ctx.subjectId);
      if (!creator) return null;
      const grantId = await findActiveGrantId(ctx);
      if (!grantId) return null;
      // Re-verifies exact grant & expiry atomically in Postgres at commit time.
      return createDelegatedMcpDraftWriter(
        { ...ctx, grantId },
        resolveCreator,
        executeDelegatedCreate,
        now,
      );
    },
  };
}
