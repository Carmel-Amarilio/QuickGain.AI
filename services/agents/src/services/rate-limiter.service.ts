import 'dotenv/config';
import { prismaClient as prisma } from '../lib/prisma.js';

/**
 * Token Bucket Rate Limiter
 *
 * Implements adaptive rate limiting for API calls using token bucket algorithm.
 * Ensures we never violate Finnhub/other API rate limits.
 */

export interface RateLimitConfig {
  apiName: string;
  maxTokens: number;      // Bucket capacity (e.g., 60 for 60/min)
  refillRate: number;     // Tokens per second (e.g., 1 for 60/min)
  initialTokens?: number;
}

export interface RateLimitStatus {
  apiName: string;
  available: number;
  capacity: number;
  refillRate: number;
  utilizationPct: number;
  estimatedWaitMs: number;
}

export class RateLimiterService {
  private buckets = new Map<string, {
    tokens: number;
    maxTokens: number;
    refillRate: number;
    lastRefill: number;
  }>();

  constructor() {
    this.initializeDefaultLimits();
  }

  /**
   * Initialize default rate limits for known APIs
   */
  private initializeDefaultLimits() {
    // Finnhub: 60 requests/minute on free tier
    // initialTokens: 1 to prevent startup burst - enforces strict 1 req/sec from first request
    this.createLimiter({
      apiName: 'finnhub',
      maxTokens: 60,
      refillRate: 1, // 60 per minute = 1 per second
      initialTokens: 1,
    });

    // NewsAPI: 100 requests/day = ~0.0012/second
    this.createLimiter({
      apiName: 'newsapi',
      maxTokens: 100,
      refillRate: 0.0012,
      initialTokens: 100,
    });

    // AWS Bedrock: Very generous, use for tracking only
    this.createLimiter({
      apiName: 'bedrock',
      maxTokens: 1000,
      refillRate: 10,
      initialTokens: 1000,
    });
  }

  /**
   * Create or update a rate limiter
   */
  createLimiter(config: RateLimitConfig): void {
    this.buckets.set(config.apiName, {
      tokens: config.initialTokens ?? config.maxTokens,
      maxTokens: config.maxTokens,
      refillRate: config.refillRate,
      lastRefill: Date.now(),
    });
  }

  /**
   * Refill tokens based on elapsed time
   */
  private refillBucket(apiName: string): void {
    const bucket = this.buckets.get(apiName);
    if (!bucket) return;

    const now = Date.now();
    const elapsedSeconds = (now - bucket.lastRefill) / 1000;
    const tokensToAdd = elapsedSeconds * bucket.refillRate;

    bucket.tokens = Math.min(bucket.maxTokens, bucket.tokens + tokensToAdd);
    bucket.lastRefill = now;
  }

  /**
   * Check if we can make N requests
   */
  canMakeRequests(apiName: string, count: number = 1): boolean {
    this.refillBucket(apiName);
    const bucket = this.buckets.get(apiName);
    return bucket ? bucket.tokens >= count : false;
  }

  /**
   * Consume tokens (make requests)
   */
  async consumeTokens(apiName: string, count: number = 1): Promise<boolean> {
    this.refillBucket(apiName);
    const bucket = this.buckets.get(apiName);

    if (!bucket || bucket.tokens < count) {
      return false;
    }

    bucket.tokens -= count;

    // Persist to database for monitoring
    await this.persistState(apiName);

    return true;
  }

  /**
   * Wait until N tokens are available
   */
  async waitForTokens(apiName: string, count: number = 1): Promise<void> {
    while (!this.canMakeRequests(apiName, count)) {
      const waitTime = this.getEstimatedWaitTime(apiName, count);
      await new Promise(resolve => setTimeout(resolve, Math.min(waitTime, 1000)));
    }
    await this.consumeTokens(apiName, count);
  }

  /**
   * Get estimated wait time in milliseconds
   */
  getEstimatedWaitTime(apiName: string, count: number = 1): number {
    this.refillBucket(apiName);
    const bucket = this.buckets.get(apiName);

    if (!bucket) return 0;
    if (bucket.tokens >= count) return 0;

    const tokensNeeded = count - bucket.tokens;
    const secondsToWait = tokensNeeded / bucket.refillRate;

    return Math.ceil(secondsToWait * 1000);
  }

  /**
   * Get current status of rate limiter
   */
  getStatus(apiName: string): RateLimitStatus | null {
    this.refillBucket(apiName);
    const bucket = this.buckets.get(apiName);

    if (!bucket) return null;

    const utilizationPct = ((bucket.maxTokens - bucket.tokens) / bucket.maxTokens) * 100;

    return {
      apiName,
      available: Math.floor(bucket.tokens),
      capacity: bucket.maxTokens,
      refillRate: bucket.refillRate,
      utilizationPct: parseFloat(utilizationPct.toFixed(2)),
      estimatedWaitMs: this.getEstimatedWaitTime(apiName, 1),
    };
  }

  /**
   * Get status for all limiters
   */
  getAllStatus(): RateLimitStatus[] {
    return Array.from(this.buckets.keys())
      .map(apiName => this.getStatus(apiName))
      .filter((status): status is RateLimitStatus => status !== null);
  }

  /**
   * Calculate optimal batch size for API calls
   */
  getOptimalBatchSize(
    apiName: string,
    totalRequests: number,
    timeWindowSeconds: number
  ): {
    batchSize: number;
    batchCount: number;
    delayBetweenBatches: number;
  } {
    const bucket = this.buckets.get(apiName);
    if (!bucket) {
      return { batchSize: 10, batchCount: 1, delayBetweenBatches: 0 };
    }

    // How many tokens will be available in the time window?
    const tokensInWindow = Math.min(
      bucket.tokens + (timeWindowSeconds * bucket.refillRate),
      bucket.maxTokens
    );

    // How many batches do we need?
    const maxPerBatch = Math.floor(bucket.maxTokens * 0.8); // Use 80% of capacity per batch
    const batchCount = Math.ceil(totalRequests / maxPerBatch);
    const batchSize = Math.ceil(totalRequests / batchCount);

    // Delay between batches
    const delayBetweenBatches = batchCount > 1
      ? Math.ceil((timeWindowSeconds * 1000) / batchCount)
      : 0;

    return {
      batchSize,
      batchCount,
      delayBetweenBatches,
    };
  }

  /**
   * Persist state to database for monitoring
   */
  private async persistState(apiName: string): Promise<void> {
    const bucket = this.buckets.get(apiName);
    if (!bucket) return;

    try {
      await prisma.apiRateLimit.upsert({
        where: { apiName },
        update: {
          currentTokens: Math.floor(bucket.tokens),
          maxTokens: bucket.maxTokens,
          refillRate: bucket.refillRate,
          lastRefill: new Date(bucket.lastRefill),
          totalCalls: { increment: 1 },
        },
        create: {
          apiName,
          currentTokens: Math.floor(bucket.tokens),
          maxTokens: bucket.maxTokens,
          refillRate: bucket.refillRate,
          lastRefill: new Date(bucket.lastRefill),
          totalCalls: 1,
        },
      });
    } catch (error) {
      // Silent fail - rate limiting should work even if DB is down
      console.error('Failed to persist rate limit state:', error);
    }
  }

  /**
   * Reset rate limiter (for testing or manual reset)
   */
  async reset(apiName: string): Promise<void> {
    const bucket = this.buckets.get(apiName);
    if (bucket) {
      bucket.tokens = bucket.maxTokens;
      bucket.lastRefill = Date.now();
      await this.persistState(apiName);
    }
  }
}

// Singleton instance
export const rateLimiter = new RateLimiterService();
