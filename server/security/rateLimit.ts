import type { Request, Response, NextFunction } from 'express';

interface Bucket {
  count: number;
  resetAt: number;
}

const MAX_BUCKETS = 10_000;
const buckets = new Map<string, Bucket>();

// Periodic cleanup to keep memory bounded
setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets.entries()) {
    if (now > bucket.resetAt) {
      buckets.delete(key);
    }
  }
}, 60_000).unref();

function evictIfFull(now: number): void {
  if (buckets.size < MAX_BUCKETS) return;
  for (const [key, bucket] of buckets.entries()) {
    if (now > bucket.resetAt) {
      buckets.delete(key);
    }
  }
  while (buckets.size >= MAX_BUCKETS) {
    const oldestKey = buckets.keys().next().value;
    if (!oldestKey) break;
    buckets.delete(oldestKey);
  }
}

export function checkRateLimitKey(options: {
  name: string;
  key: string;
  windowMs: number;
  maxRequests: number;
}): { allowed: boolean; retryAfterSec: number } {
  const bucketKey = `${options.name}:${options.key}`;
  const now = Date.now();
  const existing = buckets.get(bucketKey);

  if (!existing || now > existing.resetAt) {
    evictIfFull(now);
    buckets.set(bucketKey, { count: 1, resetAt: now + options.windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }

  existing.count += 1;
  if (existing.count > options.maxRequests) {
    const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    return { allowed: false, retryAfterSec };
  }

  return { allowed: true, retryAfterSec: 0 };
}

export function createRateLimiter(options: {
  name: string;
  windowMs: number;
  maxRequests: number;
  keyFn?: (req: Request) => string;
}) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const identity =
      options.keyFn?.(req) || req.ip || req.socket.remoteAddress || 'unknown';
    const result = checkRateLimitKey({
      name: options.name,
      key: identity,
      windowMs: options.windowMs,
      maxRequests: options.maxRequests,
    });

    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSec));
      res.status(429).json({
        error: `Too many requests. Please wait ${result.retryAfterSec}s before trying again.`,
      });
      return;
    }

    next();
  };
}
