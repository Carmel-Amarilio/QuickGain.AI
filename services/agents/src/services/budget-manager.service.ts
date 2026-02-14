import 'dotenv/config';
import { getRedisConnection } from '../queues/redis.js';
import type { Redis } from 'ioredis';
import { prismaClient as prisma } from '../lib/prisma.js';

// Configuration
const LLM_DAILY_BUDGET_TOKENS = parseInt(
  process.env.LLM_DAILY_BUDGET_TOKENS || '100000',
  10
);
const LLM_ENABLE_BUDGET_ENFORCEMENT =
  process.env.LLM_ENABLE_BUDGET_ENFORCEMENT !== 'false';
const WARNING_THRESHOLD = 0.8; // Warn at 80% usage

// Redis keys
const REDIS_KEY_PREFIX = 'llm_budget:';
const getCurrentDateKey = () => {
  const date = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
  return `${REDIS_KEY_PREFIX}${date}`;
};

export interface BudgetStatus {
  date: string;
  tokensUsed: number;
  tokensLimit: number;
  tokensRemaining: number;
  percentUsed: number;
  status: 'OK' | 'WARNING' | 'EXHAUSTED';
  resetTime: string; // ISO timestamp of next reset (midnight)
  enforcementEnabled: boolean;
}

export class BudgetManagerService {
  private redis: Redis | null = null;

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
      console.warn('⚠️  Redis not available, budget tracking will use database');
      this.redis = null;
    }
  }

  /**
   * Check if we can make an LLM call within budget
   */
  async canMakeCall(estimatedTokens: number = 500): Promise<boolean> {
    if (!LLM_ENABLE_BUDGET_ENFORCEMENT) {
      return true; // Budget enforcement disabled
    }

    const usage = await this.getCurrentUsage();
    const wouldExceed =
      usage.tokensUsed + estimatedTokens > usage.tokensLimit;

    if (wouldExceed) {
      console.warn(
        `⚠️  Budget would be exceeded: ${usage.tokensUsed + estimatedTokens}/${usage.tokensLimit} tokens`
      );
      return false;
    }

    return true;
  }

  /**
   * Estimate tokens for a given AI context
   * Rough estimation: ~4 chars per token
   */
  estimateTokens(contextSize: number): number {
    // Very rough estimation
    // Input: technical indicators (~200 tokens) + headlines (~100 tokens) + prompt (~200 tokens)
    // Output: decision (~100-200 tokens)
    // Total: ~500-700 tokens per call
    return Math.ceil(contextSize / 4) + 500;
  }

  /**
   * Record token usage
   */
  async recordUsage(tokensUsed: number): Promise<void> {
    const dateKey = getCurrentDateKey();
    const date = new Date().toISOString().split('T')[0];

    try {
      if (this.redis) {
        // Increment Redis counter
        const newTotal = await this.redis.incrby(dateKey, tokensUsed);

        // Set expiry to 48 hours (to keep yesterday's data)
        await this.redis.expire(dateKey, 48 * 60 * 60);

        // Check if we should warn
        const percentUsed = (newTotal / LLM_DAILY_BUDGET_TOKENS) * 100;
        if (
          percentUsed >= WARNING_THRESHOLD * 100 &&
          percentUsed < 100
        ) {
          console.warn(
            `⚠️  LLM Budget Warning: ${percentUsed.toFixed(1)}% used (${newTotal}/${LLM_DAILY_BUDGET_TOKENS} tokens)`
          );
        } else if (percentUsed >= 100) {
          console.error(
            `🚨 LLM Budget Exhausted: ${newTotal}/${LLM_DAILY_BUDGET_TOKENS} tokens`
          );
        }
      }

      // Also log to database for historical tracking
      await prisma.llmUsageLog.create({
        data: {
          date: new Date(date),
          tokensUsed,
        },
      });
    } catch (error) {
      console.error('Error recording token usage:', error);
    }
  }

  /**
   * Get current usage stats
   */
  async getCurrentUsage(): Promise<BudgetStatus> {
    const dateKey = getCurrentDateKey();
    const date = new Date().toISOString().split('T')[0];

    let tokensUsed = 0;

    try {
      if (this.redis) {
        // Get from Redis
        const redisValue = await this.redis.get(dateKey);
        tokensUsed = redisValue ? parseInt(redisValue, 10) : 0;
      } else {
        // Fallback to database
        const logs = await prisma.llmUsageLog.findMany({
          where: {
            date: new Date(date),
          },
        });
        tokensUsed = logs.reduce((sum, log) => sum + log.tokensUsed, 0);
      }
    } catch (error) {
      console.error('Error getting current usage:', error);
    }

    const tokensRemaining = Math.max(0, LLM_DAILY_BUDGET_TOKENS - tokensUsed);
    const percentUsed = (tokensUsed / LLM_DAILY_BUDGET_TOKENS) * 100;

    let status: 'OK' | 'WARNING' | 'EXHAUSTED';
    if (percentUsed >= 100) {
      status = 'EXHAUSTED';
    } else if (percentUsed >= WARNING_THRESHOLD * 100) {
      status = 'WARNING';
    } else {
      status = 'OK';
    }

    // Calculate reset time (midnight UTC)
    const tomorrow = new Date();
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    tomorrow.setUTCHours(0, 0, 0, 0);

    return {
      date,
      tokensUsed,
      tokensLimit: LLM_DAILY_BUDGET_TOKENS,
      tokensRemaining,
      percentUsed: parseFloat(percentUsed.toFixed(2)),
      status,
      resetTime: tomorrow.toISOString(),
      enforcementEnabled: LLM_ENABLE_BUDGET_ENFORCEMENT,
    };
  }

  /**
   * Get usage stats for multiple days
   */
  async getHistoricalUsage(days: number = 7): Promise<Array<{
    date: string;
    tokensUsed: number;
    percentOfLimit: number;
  }>> {
    const endDate = new Date();
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    try {
      const logs = await prisma.llmUsageLog.findMany({
        where: {
          date: {
            gte: startDate,
            lte: endDate,
          },
        },
        orderBy: {
          date: 'desc',
        },
      });

      // Group by date
      const byDate = new Map<string, number>();
      for (const log of logs) {
        const dateKey = log.date.toISOString().split('T')[0];
        byDate.set(dateKey, (byDate.get(dateKey) || 0) + log.tokensUsed);
      }

      // Convert to array
      return Array.from(byDate.entries()).map(([date, tokensUsed]) => ({
        date,
        tokensUsed,
        percentOfLimit: (tokensUsed / LLM_DAILY_BUDGET_TOKENS) * 100,
      }));
    } catch (error) {
      console.error('Error getting historical usage:', error);
      return [];
    }
  }

  /**
   * Reset daily budget (called automatically at midnight, or manually for testing)
   */
  async resetDailyBudget(): Promise<void> {
    const dateKey = getCurrentDateKey();

    try {
      if (this.redis) {
        await this.redis.del(dateKey);
        console.log('✅ Daily LLM budget reset');
      }
    } catch (error) {
      console.error('Error resetting daily budget:', error);
    }
  }

  /**
   * Update daily budget limit (runtime configuration)
   */
  async updateBudgetLimit(newLimit: number): Promise<void> {
    // This would update the environment variable or settings
    // For now, just log (would need settings service integration)
    console.log(`Budget limit update requested: ${newLimit} tokens`);
    // TODO: Integrate with settings service
  }

  /**
   * Store daily budget summary to database
   */
  async storeDailySummary(): Promise<void> {
    const usage = await this.getCurrentUsage();

    try {
      await prisma.dailyBudget.upsert({
        where: {
          date: new Date(usage.date),
        },
        update: {
          tokensUsed: usage.tokensUsed,
          tokensLimit: usage.tokensLimit,
          budgetStatus: usage.status,
        },
        create: {
          date: new Date(usage.date),
          tokensUsed: usage.tokensUsed,
          tokensLimit: usage.tokensLimit,
          budgetStatus: usage.status,
        },
      });
    } catch (error) {
      console.error('Error storing daily summary:', error);
    }
  }
}
