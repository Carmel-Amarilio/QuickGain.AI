import 'dotenv/config';
import { OHLCV, TechnicalIndicators } from './technical-indicators.service.js';
import { prismaClient as prisma } from '../lib/prisma.js';

// Configuration from environment
const VOLUME_SPIKE_THRESHOLD = parseFloat(
  process.env.VOLUME_SPIKE_THRESHOLD || '2.0'
);
const VOLATILITY_BREAKOUT_THRESHOLD = parseFloat(
  process.env.VOLATILITY_BREAKOUT_THRESHOLD || '1.5'
);
const FRESH_NEWS_HOURS = parseInt(process.env.FRESH_NEWS_HOURS || '4', 10);

const ENABLE_VOLUME_TRIGGER = process.env.ENABLE_VOLUME_TRIGGER !== 'false';
const ENABLE_VOLATILITY_TRIGGER =
  process.env.ENABLE_VOLATILITY_TRIGGER !== 'false';
const ENABLE_NEWS_TRIGGER = process.env.ENABLE_NEWS_TRIGGER !== 'false';

export type TriggerType = 'VOLUME_SPIKE' | 'VOLATILITY_BREAKOUT' | 'FRESH_NEWS';

export interface TriggerResult {
  triggered: boolean;
  triggerType: TriggerType;
  scoreBoost: number; // 0-20 points
  metadata?: any;
}

export interface AllTriggersResult {
  triggers: TriggerResult[];
  totalBoost: number; // Sum of all boosts (max 20)
}

export class EventTriggerService {
  /**
   * Detect volume spike
   * Threshold: current volume > threshold * average volume
   * Score boost: 0-10 points based on spike magnitude
   */
  detectVolumeSpike(bars: OHLCV[]): TriggerResult {
    if (!ENABLE_VOLUME_TRIGGER || bars.length < 10) {
      return {
        triggered: false,
        triggerType: 'VOLUME_SPIKE',
        scoreBoost: 0,
      };
    }

    try {
      const currentVolume = bars[bars.length - 1].volume;

      // Calculate average volume (last 20 bars, excluding current)
      const historicalBars = bars.slice(-21, -1);
      const avgVolume =
        historicalBars.reduce((sum, bar) => sum + bar.volume, 0) /
        historicalBars.length;

      if (avgVolume === 0) {
        return {
          triggered: false,
          triggerType: 'VOLUME_SPIKE',
          scoreBoost: 0,
        };
      }

      const volumeRatio = currentVolume / avgVolume;

      // Trigger if volume > threshold * average
      if (volumeRatio >= VOLUME_SPIKE_THRESHOLD) {
        // Score boost: 5-10 points based on magnitude
        const scoreBoost = Math.min(
          10,
          5 + Math.floor((volumeRatio - VOLUME_SPIKE_THRESHOLD) * 2)
        );

        return {
          triggered: true,
          triggerType: 'VOLUME_SPIKE',
          scoreBoost,
          metadata: {
            currentVolume,
            avgVolume,
            volumeRatio: volumeRatio.toFixed(2),
          },
        };
      }

      return {
        triggered: false,
        triggerType: 'VOLUME_SPIKE',
        scoreBoost: 0,
      };
    } catch (error) {
      console.error('Error detecting volume spike:', error);
      return {
        triggered: false,
        triggerType: 'VOLUME_SPIKE',
        scoreBoost: 0,
      };
    }
  }

  /**
   * Detect volatility breakout
   * Based on Bollinger Bands bandwidth expansion
   * Score boost: 0-8 points
   */
  detectVolatilityBreakout(indicators: TechnicalIndicators): TriggerResult {
    if (!ENABLE_VOLATILITY_TRIGGER || !indicators.bollinger) {
      return {
        triggered: false,
        triggerType: 'VOLATILITY_BREAKOUT',
        scoreBoost: 0,
      };
    }

    try {
      const { bandwidth } = indicators.bollinger;

      // Trigger if bandwidth is expanding (> threshold)
      // Higher bandwidth = higher volatility = potential breakout
      if (bandwidth >= VOLATILITY_BREAKOUT_THRESHOLD) {
        // Score boost: 3-8 points based on bandwidth
        const scoreBoost = Math.min(8, 3 + Math.floor(bandwidth / 2));

        return {
          triggered: true,
          triggerType: 'VOLATILITY_BREAKOUT',
          scoreBoost,
          metadata: {
            bandwidth: bandwidth.toFixed(2),
            threshold: VOLATILITY_BREAKOUT_THRESHOLD,
          },
        };
      }

      return {
        triggered: false,
        triggerType: 'VOLATILITY_BREAKOUT',
        scoreBoost: 0,
      };
    } catch (error) {
      console.error('Error detecting volatility breakout:', error);
      return {
        triggered: false,
        triggerType: 'VOLATILITY_BREAKOUT',
        scoreBoost: 0,
      };
    }
  }

  /**
   * Detect fresh news
   * Checks if symbol has news published within FRESH_NEWS_HOURS
   * Score boost: 0-7 points based on news count and recency
   */
  async detectFreshNews(symbolId: string): Promise<TriggerResult> {
    if (!ENABLE_NEWS_TRIGGER) {
      return {
        triggered: false,
        triggerType: 'FRESH_NEWS',
        scoreBoost: 0,
      };
    }

    try {
      const cutoffTime = new Date(
        Date.now() - FRESH_NEWS_HOURS * 60 * 60 * 1000
      );

      const recentNews = await prisma.newsItem.findMany({
        where: {
          symbolId,
          publishedAt: { gte: cutoffTime },
        },
        orderBy: { publishedAt: 'desc' },
        take: 10,
      });

      if (recentNews.length > 0) {
        // Score boost: 2-7 points based on news count
        const scoreBoost = Math.min(7, 2 + recentNews.length);

        return {
          triggered: true,
          triggerType: 'FRESH_NEWS',
          scoreBoost,
          metadata: {
            newsCount: recentNews.length,
            latestNewsAge: Math.floor(
              (Date.now() - recentNews[0].publishedAt.getTime()) / (60 * 1000)
            ), // minutes
            hoursWindow: FRESH_NEWS_HOURS,
          },
        };
      }

      return {
        triggered: false,
        triggerType: 'FRESH_NEWS',
        scoreBoost: 0,
      };
    } catch (error) {
      console.error('Error detecting fresh news:', error);
      return {
        triggered: false,
        triggerType: 'FRESH_NEWS',
        scoreBoost: 0,
      };
    }
  }

  /**
   * Check all triggers for a symbol
   * Returns array of triggered events and total score boost (max 20)
   */
  async checkAllTriggers(
    symbolId: string,
    bars: OHLCV[],
    indicators: TechnicalIndicators
  ): Promise<AllTriggersResult> {
    const triggers: TriggerResult[] = [];

    // Check volume spike
    const volumeTrigger = this.detectVolumeSpike(bars);
    if (volumeTrigger.triggered) {
      triggers.push(volumeTrigger);
    }

    // Check volatility breakout
    const volatilityTrigger = this.detectVolatilityBreakout(indicators);
    if (volatilityTrigger.triggered) {
      triggers.push(volatilityTrigger);
    }

    // Check fresh news
    const newsTrigger = await this.detectFreshNews(symbolId);
    if (newsTrigger.triggered) {
      triggers.push(newsTrigger);
    }

    // Calculate total boost (max 20 points)
    const totalBoost = Math.min(
      20,
      triggers.reduce((sum, t) => sum + t.scoreBoost, 0)
    );

    return {
      triggers,
      totalBoost,
    };
  }

  /**
   * Batch check triggers for multiple symbols
   * Returns map of symbolId -> AllTriggersResult
   */
  async checkTriggersForSymbols(
    symbols: Array<{
      symbolId: string;
      bars: OHLCV[];
      indicators: TechnicalIndicators;
    }>
  ): Promise<Map<string, AllTriggersResult>> {
    const results = new Map<string, AllTriggersResult>();

    // Process all symbols in parallel
    const triggerChecks = symbols.map(async ({ symbolId, bars, indicators }) => {
      const result = await this.checkAllTriggers(symbolId, bars, indicators);
      return { symbolId, result };
    });

    const settled = await Promise.allSettled(triggerChecks);

    for (const outcome of settled) {
      if (outcome.status === 'fulfilled') {
        results.set(outcome.value.symbolId, outcome.value.result);
      }
    }

    return results;
  }
}
