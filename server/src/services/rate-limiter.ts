import { Redis } from 'ioredis';
import { logger } from '../utils/logger.js';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface RateLimiter {
  readonly mode: 'redis' | 'memory';
  checkAndConsume(
    key: string,
    maxRequests: number,
    windowSeconds: number,
  ): Promise<RateLimitResult>;
  close(): Promise<void>;
}

/**
 * Sliding-window in-memory rate limiter used when Redis is unavailable.
 */
export class InMemoryRateLimiter implements RateLimiter {
  public readonly mode = 'memory' as const;
  private buckets = new Map<string, number[]>();

  async checkAndConsume(
    key: string,
    maxRequests: number,
    windowSeconds: number,
  ): Promise<RateLimitResult> {
    const now = Date.now();
    const windowMs = windowSeconds * 1000;
    const cutoff = now - windowMs;

    const timestamps = (this.buckets.get(key) ?? []).filter((t) => t > cutoff);
    if (timestamps.length >= maxRequests) {
      const oldest = timestamps[0];
      const retryAfterMs = Math.max(1, oldest + windowMs - now);
      this.buckets.set(key, timestamps);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      };
    }

    timestamps.push(now);
    this.buckets.set(key, timestamps);
    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - timestamps.length),
      retryAfterSeconds: 0,
    };
  }

  async close(): Promise<void> {
    this.buckets.clear();
  }
}

/**
 * Redis-backed sliding-window rate limiter safe across multiple backend instances.
 */
export class RedisRateLimiter implements RateLimiter {
  public readonly mode = 'redis' as const;
  private client: Redis;
  private fallback = new InMemoryRateLimiter();

  constructor(redisUrl: string) {
    this.client = new Redis(redisUrl, {
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
    });
    this.client.on('error', (err) => {
      logger.error('Redis rate limiter error', { error: err.message });
    });
  }

  async checkAndConsume(
    key: string,
    maxRequests: number,
    windowSeconds: number,
  ): Promise<RateLimitResult> {
    const redisKey = `krikbuzz:rl:${key}`;
    const now = Date.now();
    const windowMs = windowSeconds * 1000;
    const cutoff = now - windowMs;
    const member = `${now}-${Math.random().toString(36).slice(2, 10)}`;

    try {
      const pipeline = this.client.multi();
      pipeline.zremrangebyscore(redisKey, 0, cutoff);
      pipeline.zcard(redisKey);
      pipeline.zadd(redisKey, now, member);
      pipeline.pexpire(redisKey, windowMs + 1000);
      const results = await pipeline.exec();
      const countBefore = Number(results?.[1]?.[1] ?? 0);

      if (countBefore >= maxRequests) {
        // Remove the extra entry we optimistically added
        await this.client.zrem(redisKey, member);
        const oldest = await this.client.zrange(redisKey, 0, 0, 'WITHSCORES');
        const oldestTs = oldest.length >= 2 ? Number(oldest[1]) : now;
        const retryAfterMs = Math.max(1, oldestTs + windowMs - now);
        return {
          allowed: false,
          remaining: 0,
          retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
        };
      }

      return {
        allowed: true,
        remaining: Math.max(0, maxRequests - (countBefore + 1)),
        retryAfterSeconds: 0,
      };
    } catch (err) {
      logger.warn('Redis rate limiter failed; falling back to local memory', {
        error: err instanceof Error ? err.message : String(err),
      });
      return this.fallback.checkAndConsume(key, maxRequests, windowSeconds);
    }
  }

  async close(): Promise<void> {
    await Promise.allSettled([this.client.quit(), this.fallback.close()]);
  }
}

export function createRateLimiter(redisUrl?: string): RateLimiter {
  if (redisUrl && redisUrl.trim()) {
    return new RedisRateLimiter(redisUrl.trim());
  }
  return new InMemoryRateLimiter();
}
