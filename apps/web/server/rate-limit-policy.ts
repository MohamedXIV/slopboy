/**
 * Unified abuse-prevention, rate/size quota policy, appeal validation, and
 * moderation audit-log sanitization for Slopboy (#39).
 *
 * Kept pure (no DB/framework imports) so every boundary is fast and unit-tested.
 */

import {
  isUuid,
  MAX_DAILY_REPORTS_PER_USER,
  MAX_SHARES_PER_GAME,
} from './community-contracts.ts';

export interface SurfaceQuotaPolicy {
  readonly surface: string;
  readonly maxRequests: number;
  readonly windowMs: number;
  readonly maxPayloadBytes: number;
}

export const ABUSE_RATE_LIMITS: Readonly<Record<string, SurfaceQuotaPolicy>> = {
  reports: {
    surface: 'game.reports',
    maxRequests: MAX_DAILY_REPORTS_PER_USER,
    windowMs: 24 * 60 * 60 * 1000,
    maxPayloadBytes: 4096,
  },
  ratings: {
    surface: 'game.ratings',
    maxRequests: 30,
    windowMs: 60 * 60 * 1000,
    maxPayloadBytes: 512,
  },
  playEvents: {
    surface: 'game.play_events',
    maxRequests: 120,
    windowMs: 60 * 60 * 1000,
    maxPayloadBytes: 512,
  },
  shares: {
    surface: 'game.shares',
    maxRequests: MAX_SHARES_PER_GAME,
    windowMs: 24 * 60 * 60 * 1000,
    maxPayloadBytes: 2048,
  },
  stagedUploads: {
    surface: 'game.staged_uploads',
    maxRequests: 20,
    windowMs: 60 * 60 * 1000,
    maxPayloadBytes: 2 * 1024 * 1024,
  },
  mcpWrites: {
    surface: 'mcp.draft_writes',
    maxRequests: 30,
    windowMs: 60 * 60 * 1000,
    maxPayloadBytes: 256 * 1024,
  },
};

export interface RateLimitDecision {
  readonly allowed: boolean;
  readonly remaining: number;
  readonly retryAfterSeconds: number;
}

/**
 * Bounded per-process sliding-window rate limiter with stale bucket eviction.
 * Complements database-enforced quotas (e.g., daily report caps) for burst protection.
 */
export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly maxBuckets: number;

  constructor(options: {maxRequests: number; windowMs: number; maxBuckets?: number}) {
    if (!Number.isInteger(options.maxRequests) || options.maxRequests < 1) {
      throw RangeError('maxRequests must be a positive integer');
    }
    if (!Number.isInteger(options.windowMs) || options.windowMs < 1000) {
      throw RangeError('windowMs must be at least 1000ms');
    }
    this.maxRequests = options.maxRequests;
    this.windowMs = options.windowMs;
    this.maxBuckets = options.maxBuckets ?? 2000;
  }

  check(key: string, nowMs = Date.now()): RateLimitDecision {
    const cutoff = nowMs - this.windowMs;
    const existing = this.buckets.get(key) ?? [];
    const active = existing.filter((ts) => ts > cutoff);

    if (active.length >= this.maxRequests) {
      this.buckets.set(key, active);
      const oldest = active[0] ?? nowMs;
      const retryMs = Math.max(1000, oldest + this.windowMs - nowMs);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.ceil(retryMs / 1000),
      };
    }

    active.push(nowMs);
    this.buckets.set(key, active);
    this.evictIfNeeded(cutoff);
    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - active.length),
      retryAfterSeconds: 0,
    };
  }

  private evictIfNeeded(cutoff: number): void {
    if (this.buckets.size <= this.maxBuckets) return;
    for (const [k, timestamps] of this.buckets) {
      const live = timestamps.filter((ts) => ts > cutoff);
      if (live.length === 0) this.buckets.delete(k);
      else this.buckets.set(k, live);
      if (this.buckets.size <= this.maxBuckets) return;
    }
    // If still above cap, drop oldest inserted bucket.
    const firstKey = this.buckets.keys().next().value;
    if (firstKey !== undefined) this.buckets.delete(firstKey);
  }
}

export interface ModerationAppealInput {
  readonly reason: string;
  readonly revisionId: string | null;
}

export function parseModerationAppealInput(raw: unknown): ModerationAppealInput | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const allowedKeys = ['reason', 'revisionId'];
  if (!Object.keys(obj).every((k) => allowedKeys.includes(k))) return null;

  if (typeof obj.reason !== 'string') return null;
  const reason = sanitizeModerationAuditNote(obj.reason);
  if (reason.length < 10 || reason.length > 1000) return null;

  let revisionId: string | null = null;
  if (obj.revisionId !== undefined && obj.revisionId !== null && obj.revisionId !== '') {
    if (!isUuid(obj.revisionId)) return null;
    revisionId = obj.revisionId;
  }

  return {reason, revisionId};
}

const SENSITIVE_EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const BEARER_OR_JWT_RE = /\b(?:Bearer\s+[A-Za-z0-9._-]+|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\b/gi;
const SIGNED_QUERY_RE = /([?&](?:sig|signature|token|ticket|auth|key)=)[^&\s]+/gi;

/**
 * Strips control characters and redacts emails, bearer/JWT tokens, and signed URL
 * query credentials so moderation audit logs never leak private user secrets.
 */
export function sanitizeModerationAuditNote(raw: string): string {
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(BEARER_OR_JWT_RE, '[REDACTED_TOKEN]')
    .replace(SIGNED_QUERY_RE, '$1[REDACTED]')
    .replace(SENSITIVE_EMAIL_RE, '[REDACTED_EMAIL]')
    .trim();
}

const FORBIDDEN_LOG_KEYS = new Set([
  'storage_key',
  'storageKey',
  'source_text',
  'sourceText',
  'email',
  'password',
  'authorization',
  'cookie',
  'token',
  'secret',
]);

export function redactPrivateLogFields(
  metadata: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (FORBIDDEN_LOG_KEYS.has(key)) continue;
    if (typeof value === 'string') {
      clean[key] = sanitizeModerationAuditNote(value);
    } else if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
      clean[key] = value;
    }
  }
  return clean;
}
