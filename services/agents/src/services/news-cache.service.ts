import 'dotenv/config';
import { getRedisConnection } from '../queues/redis.js';
import type { Redis } from 'ioredis';
import { prismaClient as prisma } from '../lib/prisma.js';

// Configuration
const NEWS_CACHE_ENABLED = process.env.NEWS_CACHE_ENABLED !== 'false';
const NEWS_CACHE_TTL_SECONDS = parseInt(
  process.env.NEWS_CACHE_TTL_SECONDS || '3600', // 1 hour default
  10
);

const REDIS_NEWS_KEY_PREFIX = 'news:';

export interface NewsItem {
  id: string;
  title: string;
  source: string;
  url: string;
  publishedAt: Date;
  sentiment: string | null;
}

export interface NewsCacheStats {
  hits: number;
  misses: number;
  hitRate: number;
  totalFetches: number;
}

export class NewsCacheService {
  private redis: Redis | null = null;
  private stats = {
    hits: 0,
    misses: 0,
  };

  constructor() {
    this.initRedis();
  }

  /**
   * Initialize Redis connection
   */
  private async initRedis() {
    if (!NEWS_CACHE_ENABLED) {
      console.log('ℹ️  News caching disabled');
      return;
    }

    try {
      this.redis = await getRedisConnection();
    } catch (error) {
      console.warn('⚠️  Redis not available, news caching disabled');
      this.redis = null;
    }
  }

  /**
   * Get news from cache or fetch from database
   */
  async getOrFetch(symbolId: string, symbol: string): Promise<NewsItem[]> {
    // Try cache first
    if (this.redis && NEWS_CACHE_ENABLED) {
      const cached = await this.getFromCache(symbolId);
      if (cached) {
        this.stats.hits++;
        return cached;
      }
    }

    // Cache miss - fetch from database
    this.stats.misses++;
    const news = await this.fetchFromDatabase(symbolId);

    // Store in cache for next time
    if (this.redis && NEWS_CACHE_ENABLED && news.length > 0) {
      await this.storeInCache(symbolId, news);
    }

    return news;
  }

  /**
   * Get news from Redis cache
   */
  private async getFromCache(symbolId: string): Promise<NewsItem[] | null> {
    if (!this.redis) return null;

    try {
      const key = `${REDIS_NEWS_KEY_PREFIX}${symbolId}`;
      const cached = await this.redis.get(key);

      if (cached) {
        const parsed = JSON.parse(cached);
        // Convert publishedAt strings back to Date objects
        return parsed.map((item: any) => ({
          ...item,
          publishedAt: new Date(item.publishedAt),
        }));
      }

      return null;
    } catch (error) {
      console.error('Error reading from news cache:', error);
      return null;
    }
  }

  /**
   * Store news in Redis cache
   */
  private async storeInCache(
    symbolId: string,
    news: NewsItem[]
  ): Promise<void> {
    if (!this.redis) return;

    try {
      const key = `${REDIS_NEWS_KEY_PREFIX}${symbolId}`;
      const serialized = JSON.stringify(news);

      await this.redis.setex(key, NEWS_CACHE_TTL_SECONDS, serialized);
    } catch (error) {
      console.error('Error storing in news cache:', error);
    }
  }

  /**
   * Fetch news from database
   */
  private async fetchFromDatabase(symbolId: string): Promise<NewsItem[]> {
    try {
      const cutoffTime = new Date(Date.now() - 24 * 60 * 60 * 1000); // Last 24h

      const items = await prisma.newsItem.findMany({
        where: {
          symbolId,
          publishedAt: { gte: cutoffTime },
        },
        orderBy: { publishedAt: 'desc' },
        take: 10,
      });

      return items.map(item => ({
        id: item.id,
        title: item.title,
        source: item.source,
        url: item.url,
        publishedAt: item.publishedAt,
        sentiment: item.sentiment,
      }));
    } catch (error) {
      console.error('Error fetching news from database:', error);
      return [];
    }
  }

  /**
   * Batch fetch news for multiple symbols
   * Returns map of symbolId -> NewsItem[]
   */
  async batchGetOrFetch(
    symbols: Array<{ symbolId: string; symbol: string }>
  ): Promise<Map<string, NewsItem[]>> {
    const results = new Map<string, NewsItem[]>();

    // Process all symbols in parallel
    const promises = symbols.map(async ({ symbolId, symbol }) => {
      const news = await this.getOrFetch(symbolId, symbol);
      return { symbolId, news };
    });

    const settled = await Promise.allSettled(promises);

    for (const outcome of settled) {
      if (outcome.status === 'fulfilled') {
        results.set(outcome.value.symbolId, outcome.value.news);
      }
    }

    return results;
  }

  /**
   * Cache fresh news after collection
   * Called by news collection worker to populate cache
   */
  async cacheNews(symbolId: string, news: NewsItem[]): Promise<void> {
    if (this.redis && NEWS_CACHE_ENABLED) {
      await this.storeInCache(symbolId, news);
    }
  }

  /**
   * Invalidate cache for a symbol
   */
  async invalidate(symbolId: string): Promise<void> {
    if (!this.redis) return;

    try {
      const key = `${REDIS_NEWS_KEY_PREFIX}${symbolId}`;
      await this.redis.del(key);
    } catch (error) {
      console.error('Error invalidating news cache:', error);
    }
  }

  /**
   * Invalidate all news cache
   */
  async invalidateAll(): Promise<void> {
    if (!this.redis) return;

    try {
      const keys = await this.redis.keys(`${REDIS_NEWS_KEY_PREFIX}*`);
      if (keys.length > 0) {
        await this.redis.del(...keys);
        console.log(`✅ Invalidated ${keys.length} news cache entries`);
      }
    } catch (error) {
      console.error('Error invalidating all news cache:', error);
    }
  }

  /**
   * Get cache statistics
   */
  getStats(): NewsCacheStats {
    const totalFetches = this.stats.hits + this.stats.misses;
    const hitRate = totalFetches > 0 ? this.stats.hits / totalFetches : 0;

    return {
      hits: this.stats.hits,
      misses: this.stats.misses,
      hitRate: parseFloat((hitRate * 100).toFixed(2)),
      totalFetches,
    };
  }

  /**
   * Reset statistics
   */
  resetStats(): void {
    this.stats = { hits: 0, misses: 0 };
  }

  /**
   * Get cache size (number of cached symbols)
   */
  async getCacheSize(): Promise<number> {
    if (!this.redis) return 0;

    try {
      const keys = await this.redis.keys(`${REDIS_NEWS_KEY_PREFIX}*`);
      return keys.length;
    } catch (error) {
      console.error('Error getting cache size:', error);
      return 0;
    }
  }

  /**
   * Warm up cache for active symbols
   * Useful to run before signal analysis to maximize cache hits
   */
  async warmupCache(): Promise<void> {
    if (!this.redis || !NEWS_CACHE_ENABLED) {
      console.log('⚠️  Cache warmup skipped (Redis or caching disabled)');
      return;
    }

    console.log('🔥 Warming up news cache...');

    const symbols = await prisma.symbol.findMany({
      where: { isActive: true },
      select: { id: true, symbol: true },
    });

    let warmedUp = 0;

    for (const { id: symbolId, symbol } of symbols) {
      const news = await this.fetchFromDatabase(symbolId);
      if (news.length > 0) {
        await this.storeInCache(symbolId, news);
        warmedUp++;
      }
    }

    console.log(`✅ Warmed up cache for ${warmedUp}/${symbols.length} symbols`);
  }
}
