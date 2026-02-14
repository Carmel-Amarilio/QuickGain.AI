import 'dotenv/config';
import { Redis } from 'ioredis';
import { Quote } from './finnhub.service.js';

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
const QUOTE_CACHE_TTL = parseInt(process.env.QUOTE_CACHE_TTL_SECONDS || '120', 10); // Default: 2 minutes

/**
 * QuoteCacheService: Shared Redis cache for real-time stock quotes
 *
 * Purpose:
 * - Avoid duplicate Finnhub API calls between Market Scanner (Tier1) and Stage A
 * - Market Scanner fetches quotes → writes to cache
 * - Stage A reuses cached quotes → no duplicate API calls
 * - TTL: 1-3 minutes (default 2 min) - quotes are real-time but can be reused briefly
 *
 * Cache Key Format: `quote:{SYMBOL}`
 * Cache Value: JSON-serialized Quote object
 *
 * Usage:
 * ```typescript
 * // Market Scanner (Tier1) - Write to cache after fetching
 * const quote = await finnhubService.getQuote(symbol);
 * await quoteCacheService.set(symbol, quote);
 *
 * // Stage A - Check cache before fetching
 * const cached = await quoteCacheService.get(symbol);
 * if (!cached) {
 *   const fresh = await finnhubService.getQuote(symbol);
 *   await quoteCacheService.set(symbol, fresh);
 * }
 * ```
 */
export class QuoteCacheService {
  private redis: Redis;
  private ttl: number;
  private enabled: boolean;

  constructor() {
    this.redis = new Redis(REDIS_URL, {
      maxRetriesPerRequest: 3,
      retryStrategy: (times) => {
        if (times > 3) return null; // Stop retrying after 3 attempts
        return Math.min(times * 100, 2000); // Exponential backoff
      },
      lazyConnect: false,
    });

    this.ttl = QUOTE_CACHE_TTL;
    this.enabled = process.env.QUOTE_CACHE_ENABLED !== 'false'; // Enabled by default

    this.redis.on('error', (err) => {
      console.error('❌ [QuoteCache] Redis connection error:', err.message);
    });

    this.redis.on('connect', () => {
      console.log('✅ [QuoteCache] Redis connected');
    });
  }

  /**
   * Get a cached quote for a symbol
   * Returns null if not found or cache disabled
   */
  async get(symbol: string): Promise<Quote | null> {
    if (!this.enabled) return null;

    try {
      const key = this.buildKey(symbol);
      const cached = await this.redis.get(key);

      if (!cached) {
        return null;
      }

      const quote = JSON.parse(cached) as Quote;
      return quote;
    } catch (error) {
      console.error(`⚠️  [QuoteCache] Error getting ${symbol}:`, (error as Error).message);
      return null; // Safe fallback - don't break on cache errors
    }
  }

  /**
   * Set a quote in the cache with TTL
   */
  async set(symbol: string, quote: Quote): Promise<void> {
    if (!this.enabled) return;

    try {
      const key = this.buildKey(symbol);
      const value = JSON.stringify(quote);
      await this.redis.setex(key, this.ttl, value);
    } catch (error) {
      console.error(`⚠️  [QuoteCache] Error setting ${symbol}:`, (error as Error).message);
      // Don't throw - cache errors should not break the pipeline
    }
  }

  /**
   * Get multiple quotes in a single batch (uses pipeline for efficiency)
   */
  async getBatch(symbols: string[]): Promise<Map<string, Quote>> {
    if (!this.enabled) return new Map();

    try {
      const keys = symbols.map(s => this.buildKey(s));
      const pipeline = this.redis.pipeline();

      keys.forEach(key => pipeline.get(key));

      const results = await pipeline.exec();
      const quotes = new Map<string, Quote>();

      if (!results) return quotes;

      results.forEach((result, i) => {
        const [err, value] = result;
        if (!err && value) {
          try {
            const quote = JSON.parse(value as string) as Quote;
            quotes.set(symbols[i], quote);
          } catch (parseError) {
            // Skip invalid JSON
          }
        }
      });

      return quotes;
    } catch (error) {
      console.error('⚠️  [QuoteCache] Error getting batch:', (error as Error).message);
      return new Map(); // Safe fallback
    }
  }

  /**
   * Set multiple quotes in a single batch (uses pipeline for efficiency)
   */
  async setBatch(quotes: Map<string, Quote>): Promise<void> {
    if (!this.enabled) return;

    try {
      const pipeline = this.redis.pipeline();

      quotes.forEach((quote, symbol) => {
        const key = this.buildKey(symbol);
        const value = JSON.stringify(quote);
        pipeline.setex(key, this.ttl, value);
      });

      await pipeline.exec();
    } catch (error) {
      console.error('⚠️  [QuoteCache] Error setting batch:', (error as Error).message);
      // Don't throw - cache errors should not break the pipeline
    }
  }

  /**
   * Check if a quote exists in cache (without retrieving it)
   */
  async has(symbol: string): Promise<boolean> {
    if (!this.enabled) return false;

    try {
      const key = this.buildKey(symbol);
      const exists = await this.redis.exists(key);
      return exists === 1;
    } catch (error) {
      return false;
    }
  }

  /**
   * Clear all quotes from cache (useful for testing)
   */
  async clear(): Promise<void> {
    if (!this.enabled) return;

    try {
      const keys = await this.redis.keys('quote:*');
      if (keys.length > 0) {
        await this.redis.del(...keys);
      }
    } catch (error) {
      console.error('⚠️  [QuoteCache] Error clearing cache:', (error as Error).message);
    }
  }

  /**
   * Get cache statistics
   */
  async getStats(): Promise<{
    enabled: boolean;
    ttl: number;
    totalCached: number;
  }> {
    try {
      const keys = await this.redis.keys('quote:*');
      return {
        enabled: this.enabled,
        ttl: this.ttl,
        totalCached: keys.length,
      };
    } catch (error) {
      return {
        enabled: this.enabled,
        ttl: this.ttl,
        totalCached: 0,
      };
    }
  }

  /**
   * Build Redis key for a symbol
   */
  private buildKey(symbol: string): string {
    return `quote:${symbol.toUpperCase()}`;
  }

  /**
   * Close Redis connection (for graceful shutdown)
   */
  async close(): Promise<void> {
    await this.redis.quit();
  }
}

// Singleton instance
export const quoteCacheService = new QuoteCacheService();
