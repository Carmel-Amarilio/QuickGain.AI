import 'dotenv/config';
import {
  TechnicalIndicatorsService,
  TechnicalIndicators,
  OHLCV,
} from './technical-indicators.service.js';
import { EventTriggerService } from './event-trigger.service.js';
import { prismaClient as prisma } from '../lib/prisma.js';

// Configuration
const MIN_BARS_REQUIRED = 26; // Minimum bars for MACD calculation
const MIN_QUANT_SCORE_FOR_LLM = parseInt(
  process.env.MIN_QUANT_SCORE_FOR_LLM || '65',
  10
);

export interface ScoredCandidate {
  symbolId: string;
  symbol: string;
  currentPrice: number;
  technicalScore: number;
  eventScore: number;
  compositeScore: number;
  indicators: TechnicalIndicators;
  triggers?: Array<{
    type: string;
    score: number;
    metadata?: any;
  }>;
  bars: OHLCV[];
}

export interface StageAResult {
  allScored: ScoredCandidate[];
  qualified: ScoredCandidate[];
  stats: {
    totalSymbols: number;
    scored: number;
    qualified: number;
    insufficientData: number;
    errors: number;
    avgScore: number;
    processingTimeMs: number;
  };
}

export class StageAScorerService {
  private indicatorsService: TechnicalIndicatorsService;
  private eventTriggerService: EventTriggerService;

  constructor() {
    this.indicatorsService = new TechnicalIndicatorsService();
    this.eventTriggerService = new EventTriggerService();
  }

  /**
   * Score all active symbols in batches
   * This is Stage A: Fast, cheap, quantitative screening
   */
  async scoreAllSymbols(): Promise<StageAResult> {
    const startTime = Date.now();

    console.log('📊 [Stage A] Starting quantitative scoring...');

    // Fetch all active symbols
    const symbols = await prisma.symbol.findMany({
      where: { isActive: true },
      select: { id: true, symbol: true },
    });

    if (symbols.length === 0) {
      console.log('⚠️  No active symbols found');
      return this.emptyResult(0);
    }

    console.log(`  Processing ${symbols.length} symbols...`);

    // Fetch ALL bars in one query for efficiency
    const symbolIds = symbols.map(s => s.id);
    const allBars = await prisma.marketBar.findMany({
      where: { symbolId: { in: symbolIds } },
      orderBy: { timestamp: 'desc' },
      take: 100 * symbolIds.length, // 100 bars per symbol max
    });

    // Group bars by symbol
    const barsBySymbol = new Map<string, any[]>();
    for (const bar of allBars) {
      if (!barsBySymbol.has(bar.symbolId)) {
        barsBySymbol.set(bar.symbolId, []);
      }
      barsBySymbol.get(bar.symbolId)!.push(bar);
    }

    // Process all symbols in parallel batches
    const scoringPromises = symbols.map(({ id: symbolId, symbol }) =>
      this.scoreSymbol(symbolId, symbol, barsBySymbol.get(symbolId) || [])
    );

    const results = await Promise.allSettled(scoringPromises);

    // Collect results
    const allScored: ScoredCandidate[] = [];
    const qualified: ScoredCandidate[] = [];
    let insufficientData = 0;
    let errors = 0;

    for (const result of results) {
      if (result.status === 'fulfilled' && result.value) {
        allScored.push(result.value);
        if (result.value.compositeScore >= MIN_QUANT_SCORE_FOR_LLM) {
          qualified.push(result.value);
        }
      } else if (result.status === 'fulfilled' && !result.value) {
        insufficientData++;
      } else {
        errors++;
      }
    }

    // Sort qualified candidates by composite score (descending)
    qualified.sort((a, b) => b.compositeScore - a.compositeScore);

    const avgScore =
      allScored.length > 0
        ? allScored.reduce((sum, c) => sum + c.compositeScore, 0) /
          allScored.length
        : 0;

    const processingTimeMs = Date.now() - startTime;

    console.log(
      `✅ [Stage A] Scored ${allScored.length}/${symbols.length} symbols in ${processingTimeMs}ms`
    );
    console.log(
      `  Qualified for Stage B: ${qualified.length} (score >= ${MIN_QUANT_SCORE_FOR_LLM})`
    );
    console.log(`  Average score: ${avgScore.toFixed(1)}`);

    if (qualified.length > 0) {
      console.log(
        `  Top 5: ${qualified
          .slice(0, 5)
          .map(c => `${c.symbol}(${c.compositeScore.toFixed(1)})`)
          .join(', ')}`
      );
    }

    return {
      allScored,
      qualified,
      stats: {
        totalSymbols: symbols.length,
        scored: allScored.length,
        qualified: qualified.length,
        insufficientData,
        errors,
        avgScore,
        processingTimeMs,
      },
    };
  }

  /**
   * Score a single symbol
   */
  private async scoreSymbol(
    symbolId: string,
    symbol: string,
    bars: any[]
  ): Promise<ScoredCandidate | null> {
    try {
      // Check if we have enough data
      if (bars.length < MIN_BARS_REQUIRED) {
        return null; // Insufficient data
      }

      // Convert to OHLCV format (reverse to chronological order)
      const ohlcvBars: OHLCV[] = bars
        .sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime())
        .slice(-100) // Keep most recent 100 bars
        .map(bar => ({
          timestamp: bar.timestamp,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: bar.volume,
        }));

      const currentPrice = ohlcvBars[ohlcvBars.length - 1].close;

      // Calculate technical indicators
      const indicators = this.indicatorsService.calculateAll(
        ohlcvBars,
        currentPrice
      );

      // Calculate technical score
      const technicalScore = this.indicatorsService.scoreSignal(indicators);

      // Check event triggers and calculate event score boost
      const triggerResults = await this.eventTriggerService.checkAllTriggers(
        symbolId,
        ohlcvBars,
        indicators
      );

      const eventScore = triggerResults.totalBoost;
      const triggers = triggerResults.triggers;

      // Composite score = technical score + event boost (max 100)
      const compositeScore = Math.min(100, technicalScore + eventScore);

      return {
        symbolId,
        symbol,
        currentPrice,
        technicalScore,
        eventScore,
        compositeScore,
        indicators,
        triggers: triggers.length > 0 ? triggers.map(t => ({ type: t.triggerType, score: t.scoreBoost, metadata: t.metadata })) : undefined,
        bars: ohlcvBars,
      };
    } catch (error) {
      console.error(`  ✗ Error scoring ${symbol}:`, (error as Error).message);
      throw error; // Will be caught by Promise.allSettled
    }
  }

  /**
   * Store Stage A results to database
   */
  async storeResults(candidates: ScoredCandidate[]): Promise<void> {
    if (candidates.length === 0) return;

    const timestamp = new Date();

    // Batch insert all Stage A scores
    await prisma.stageAScore.createMany({
      data: candidates.map(c => ({
        symbolId: c.symbolId,
        timestamp,
        technicalScore: c.technicalScore,
        eventScore: c.eventScore > 0 ? c.eventScore : null,
        compositeScore: c.compositeScore,
        indicators: c.indicators as any,
        triggers: c.triggers ? (c.triggers as any) : null,
        passedToStageB: c.compositeScore >= MIN_QUANT_SCORE_FOR_LLM,
      })),
      skipDuplicates: true,
    });

    console.log(`💾 [Stage A] Stored ${candidates.length} score records`);
  }

  /**
   * Get top N candidates for Stage B
   */
  getTopCandidates(
    qualified: ScoredCandidate[],
    topN: number
  ): ScoredCandidate[] {
    return qualified.slice(0, topN);
  }

  /**
   * Helper: Empty result
   */
  private emptyResult(totalSymbols: number): StageAResult {
    return {
      allScored: [],
      qualified: [],
      stats: {
        totalSymbols,
        scored: 0,
        qualified: 0,
        insufficientData: 0,
        errors: 0,
        avgScore: 0,
        processingTimeMs: 0,
      },
    };
  }
}
