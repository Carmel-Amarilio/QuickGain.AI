import 'dotenv/config';
import { getRedisConnection } from '../queues/redis.js';
import type { Redis } from 'ioredis';
import { Quote } from './finnhub.service.js';

/**
 * Quote-based Micro-Indicators Service
 *
 * Builds momentum and breakout signals from real-time quote snapshots
 * instead of historical candles (critical for Finnhub free tier).
 *
 * Stores quote snapshots in Redis with timestamps and calculates:
 * - Momentum over 1m, 5m, 15m windows
 * - Rolling high/low over 15m
 * - Breakout % from rolling high
 * - Intraday range % over last 15m
 */

export interface QuoteSnapshot {
  symbol: string;
  timestamp: number; // Unix timestamp in ms
  price: number;
  high: number;
  low: number;
  open: number;
  previousClose: number;
  change: number;
  changePct: number;
}

export interface MicroIndicators {
  // Momentum signals (% change over time windows)
  momentum_1m: number | null;   // Price change over last 1 minute
  momentum_5m: number | null;   // Price change over last 5 minutes
  momentum_15m: number | null;  // Price change over last 15 minutes

  // Rolling range (support/resistance levels)
  rolling_high_15m: number | null;
  rolling_low_15m: number | null;

  // Breakout signals
  breakout_pct: number | null;        // (price - rolling_high) / rolling_high
  breakdown_pct: number | null;       // (price - rolling_low) / rolling_low

  // Volatility
  intraday_range_pct: number | null;  // (high - low) / prev_close over last 15m

  // Data quality flag
  data_quality: 'full' | 'partial' | 'insufficient';
  snapshots_count: number;
}

export class QuoteMicroIndicatorsService {
  private redis: Redis | null = null;
  private readonly SNAPSHOT_KEY_PREFIX = 'quote_snapshots:';
  private readonly SNAPSHOT_TTL_SECONDS = 60 * 60; // Keep snapshots for 1 hour
  private readonly MAX_SNAPSHOTS_PER_SYMBOL = 100; // Store up to 100 snapshots

  constructor() {
    this.initRedis();
  }

  /**
   * Initialize Redis connection
   */
  private async initRedis() {
    try {
      this.redis = await getRedisConnection();
    } catch (error) {
      console.warn('⚠️  Redis not available, quote micro-indicators disabled');
      this.redis = null;
    }
  }

  /**
   * Store a quote snapshot in Redis
   */
  async storeSnapshot(symbol: string, quote: Quote): Promise<void> {
    if (!this.redis) return; // Redis not available

    const snapshot: QuoteSnapshot = {
      symbol,
      timestamp: Date.now(),
      price: quote.c,
      high: quote.h,
      low: quote.l,
      open: quote.o,
      previousClose: quote.pc,
      change: quote.d,
      changePct: quote.dp,
    };

    const key = `${this.SNAPSHOT_KEY_PREFIX}${symbol}`;

    try {
      // Add snapshot to sorted set (score = timestamp)
      await this.redis.zadd(key, snapshot.timestamp, JSON.stringify(snapshot));

      // Trim to keep only last N snapshots
      await this.redis.zremrangebyrank(key, 0, -(this.MAX_SNAPSHOTS_PER_SYMBOL + 1));

      // Set expiry
      await this.redis.expire(key, this.SNAPSHOT_TTL_SECONDS);
    } catch (error) {
      console.error(`Failed to store quote snapshot for ${symbol}:`, error);
    }
  }

  /**
   * Get snapshots within a time window
   */
  async getSnapshotsInWindow(
    symbol: string,
    windowMinutes: number
  ): Promise<QuoteSnapshot[]> {
    if (!this.redis) return []; // Redis not available

    const key = `${this.SNAPSHOT_KEY_PREFIX}${symbol}`;
    const now = Date.now();
    const windowStartMs = now - windowMinutes * 60 * 1000;

    try {
      const results = await this.redis.zrangebyscore(key, windowStartMs, now);
      return results.map((r: string) => JSON.parse(r) as QuoteSnapshot);
    } catch (error) {
      console.error(`Failed to get snapshots for ${symbol}:`, error);
      return [];
    }
  }

  /**
   * Get the latest snapshot for a symbol
   */
  async getLatestSnapshot(symbol: string): Promise<QuoteSnapshot | null> {
    if (!this.redis) return null;

    const key = `${this.SNAPSHOT_KEY_PREFIX}${symbol}`;

    try {
      // Get the most recent snapshot (highest score/timestamp)
      const results = await this.redis.zrange(key, -1, -1);
      if (results.length === 0) return null;

      return JSON.parse(results[0]) as QuoteSnapshot;
    } catch (error) {
      console.error(`Failed to get latest snapshot for ${symbol}:`, error);
      return null;
    }
  }

  /**
   * Calculate micro-indicators from stored snapshots
   */
  async calculateMicroIndicators(symbol: string, currentQuote: Quote): Promise<MicroIndicators> {
    // Get snapshots for different time windows
    const snapshots_15m = await this.getSnapshotsInWindow(symbol, 15);
    const snapshots_5m = await this.getSnapshotsInWindow(symbol, 5);
    const snapshots_1m = await this.getSnapshotsInWindow(symbol, 1);

    const currentPrice = currentQuote.c;
    const previousClose = currentQuote.pc;

    // Determine data quality
    let data_quality: 'full' | 'partial' | 'insufficient' = 'insufficient';
    if (snapshots_15m.length >= 5) {
      data_quality = 'full';
    } else if (snapshots_15m.length >= 2) {
      data_quality = 'partial';
    }

    // Calculate momentum (% price change over time windows)
    const momentum_1m = this.calculateMomentum(snapshots_1m, currentPrice);
    const momentum_5m = this.calculateMomentum(snapshots_5m, currentPrice);
    const momentum_15m = this.calculateMomentum(snapshots_15m, currentPrice);

    // Calculate rolling high/low over 15m
    const rolling_high_15m = this.calculateRollingHigh(snapshots_15m, currentQuote.h);
    const rolling_low_15m = this.calculateRollingLow(snapshots_15m, currentQuote.l);

    // Calculate breakout %
    const breakout_pct = rolling_high_15m !== null
      ? ((currentPrice - rolling_high_15m) / rolling_high_15m) * 100
      : null;

    const breakdown_pct = rolling_low_15m !== null
      ? ((currentPrice - rolling_low_15m) / rolling_low_15m) * 100
      : null;

    // Calculate intraday range % over 15m window
    const intraday_range_pct = this.calculateIntradayRange(snapshots_15m, currentQuote, previousClose);

    return {
      momentum_1m,
      momentum_5m,
      momentum_15m,
      rolling_high_15m,
      rolling_low_15m,
      breakout_pct,
      breakdown_pct,
      intraday_range_pct,
      data_quality,
      snapshots_count: snapshots_15m.length,
    };
  }

  /**
   * Calculate momentum (% price change from oldest snapshot to current)
   */
  private calculateMomentum(snapshots: QuoteSnapshot[], currentPrice: number): number | null {
    if (snapshots.length === 0) return null;

    // Get oldest snapshot in window
    const oldest = snapshots[0];
    const oldestPrice = oldest.price;

    return ((currentPrice - oldestPrice) / oldestPrice) * 100;
  }

  /**
   * Calculate rolling high (max price in window including current)
   */
  private calculateRollingHigh(snapshots: QuoteSnapshot[], currentHigh: number): number | null {
    if (snapshots.length === 0) return currentHigh;

    const snapshotHighs = snapshots.map(s => s.high);
    return Math.max(...snapshotHighs, currentHigh);
  }

  /**
   * Calculate rolling low (min price in window including current)
   */
  private calculateRollingLow(snapshots: QuoteSnapshot[], currentLow: number): number | null {
    if (snapshots.length === 0) return currentLow;

    const snapshotLows = snapshots.map(s => s.low);
    return Math.min(...snapshotLows, currentLow);
  }

  /**
   * Calculate intraday range % over window
   */
  private calculateIntradayRange(
    snapshots: QuoteSnapshot[],
    currentQuote: Quote,
    previousClose: number
  ): number | null {
    if (snapshots.length === 0) {
      // Fallback: use current quote's intraday range
      return ((currentQuote.h - currentQuote.l) / previousClose) * 100;
    }

    // Get max high and min low across all snapshots + current
    const allHighs = [...snapshots.map(s => s.high), currentQuote.h];
    const allLows = [...snapshots.map(s => s.low), currentQuote.l];

    const maxHigh = Math.max(...allHighs);
    const minLow = Math.min(...allLows);

    return ((maxHigh - minLow) / previousClose) * 100;
  }

  /**
   * Clear old snapshots for a symbol
   */
  async clearSnapshots(symbol: string): Promise<void> {
    if (!this.redis) return; // Redis not available

    const key = `${this.SNAPSHOT_KEY_PREFIX}${symbol}`;
    try {
      await this.redis.del(key);
    } catch (error) {
      console.error(`Failed to clear snapshots for ${symbol}:`, error);
    }
  }

  /**
   * Get snapshot count for a symbol
   */
  async getSnapshotCount(symbol: string): Promise<number> {
    if (!this.redis) return 0; // Redis not available

    const key = `${this.SNAPSHOT_KEY_PREFIX}${symbol}`;
    try {
      return await this.redis.zcard(key);
    } catch (error) {
      console.error(`Failed to get snapshot count for ${symbol}:`, error);
      return 0;
    }
  }
}

// Singleton instance
export const quoteMicroIndicators = new QuoteMicroIndicatorsService();
