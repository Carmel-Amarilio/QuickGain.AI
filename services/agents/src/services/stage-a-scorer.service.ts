import 'dotenv/config';
import {
  TechnicalIndicatorsService,
  TechnicalIndicators,
  OHLCV,
} from './technical-indicators.service.js';
import { EventTriggerService } from './event-trigger.service.js';
import { FinnhubService, Quote } from './finnhub.service.js';
import { quoteMicroIndicators } from './quote-micro-indicators.service.js';
import { rateLimiter } from './rate-limiter.service.js';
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
  private finnhubService: FinnhubService;

  constructor() {
    this.indicatorsService = new TechnicalIndicatorsService();
    this.eventTriggerService = new EventTriggerService();
    this.finnhubService = new FinnhubService();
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
      // Check if we have enough data for full technical analysis
      if (bars.length < MIN_BARS_REQUIRED) {
        // FALLBACK: Fetch current quote and do basic scoring
        // This ensures ALL symbols get scored, not just those with cached bars
        return await this.scoreFromQuote(symbolId, symbol);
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
   * Score a symbol using quote-only data (fallback for symbols without bars)
   * This ensures ALL symbols get scored, even without historical data
   * NEW: Uses micro-indicators instead of defaulting to RSI=50
   * OPTIMIZATION: Uses stored snapshots from Market Scanner instead of fetching new quotes
   */
  private async scoreFromQuote(
    symbolId: string,
    symbol: string
  ): Promise<ScoredCandidate | null> {
    try {
      // Get the latest stored snapshot (from Market Scanner)
      const latestSnapshot = await quoteMicroIndicators.getLatestSnapshot(symbol);

      if (!latestSnapshot) {
        // No data available - Market Scanner hasn't processed this symbol yet
        // Skip scoring for now (will be scored in next cycle)
        return null;
      }

      // Reconstruct Quote object from snapshot
      const quote = {
        c: latestSnapshot.price,
        d: latestSnapshot.change,
        dp: latestSnapshot.changePct,
        h: latestSnapshot.high,
        l: latestSnapshot.low,
        o: latestSnapshot.open,
        pc: latestSnapshot.previousClose,
        t: Math.floor(latestSnapshot.timestamp / 1000), // Convert to seconds
      };

      // Calculate micro-indicators from stored snapshots (no API call needed!)
      const microIndicators = await quoteMicroIndicators.calculateMicroIndicators(symbol, quote);

      // Enhanced scoring using micro-indicators when available
      let score = 0;

      // 1. Momentum scoring (0-40 pts)
      // Use micro-indicators if available, otherwise fallback to current change
      if (microIndicators.momentum_15m !== null && microIndicators.data_quality !== 'insufficient') {
        // Use 15m momentum as primary signal
        const absMomentum = Math.abs(microIndicators.momentum_15m);
        score += Math.min(40, absMomentum * 8); // 5% momentum = 40pts
      } else {
        // Fallback: Current day momentum
        const absChange = Math.abs(quote.dp);
        score += Math.min(40, absChange * 8);
      }

      // 2. Breakout/breakdown scoring (0-25 pts)
      if (microIndicators.breakout_pct !== null && microIndicators.rolling_high_15m !== null) {
        // Positive breakout or negative breakdown = signal
        const absBreakout = Math.max(
          Math.abs(microIndicators.breakout_pct || 0),
          Math.abs(microIndicators.breakdown_pct || 0)
        );
        score += Math.min(25, absBreakout * 25); // 1% breakout = 25pts
      }

      // 3. Intraday volatility (0-20 pts)
      if (microIndicators.intraday_range_pct !== null) {
        score += Math.min(20, microIndicators.intraday_range_pct * 4); // 5% range = 20pts
      } else {
        // Fallback: Current range
        const rangePct = ((quote.h - quote.l) / quote.pc) * 100;
        score += Math.min(20, rangePct * 4);
      }

      // 4. Gap analysis (0-15 pts)
      const gapPct = Math.abs((quote.o - quote.pc) / quote.pc) * 100;
      score += Math.min(15, gapPct * 7.5); // 2% gap = 15pts

      // Create indicators object with micro-indicators (NO default RSI=50!)
      const indicators: TechnicalIndicators = {
        rsi: undefined, // Don't default to 50 - we don't have candles!
        macd: undefined,
        ema: undefined,
        bollinger: undefined,
        vwapDistance: 0,
        microIndicators: {
          momentum_1m: microIndicators.momentum_1m,
          momentum_5m: microIndicators.momentum_5m,
          momentum_15m: microIndicators.momentum_15m,
          rolling_high_15m: microIndicators.rolling_high_15m,
          rolling_low_15m: microIndicators.rolling_low_15m,
          breakout_pct: microIndicators.breakout_pct,
          breakdown_pct: microIndicators.breakdown_pct,
          intraday_range_pct: microIndicators.intraday_range_pct,
          data_quality: microIndicators.data_quality,
          snapshots_count: microIndicators.snapshots_count,
        },
        data_source: 'quotes_only', // Flag to indicate we're using quotes, not candles
      };

      // Create minimal OHLCV bar from quote
      const currentBar: OHLCV = {
        timestamp: new Date(quote.t * 1000),
        open: quote.o,
        high: quote.h,
        low: quote.l,
        close: quote.c,
        volume: 0, // Not available in quote
      };

      return {
        symbolId,
        symbol,
        currentPrice: quote.c,
        technicalScore: Math.min(100, Math.max(0, score)),
        eventScore: 0, // No event triggers without historical data
        compositeScore: Math.min(100, Math.max(0, score)),
        indicators,
        triggers: undefined,
        bars: [currentBar],
      };
    } catch (error) {
      console.error(`  ✗ Error fetching quote for ${symbol}:`, (error as Error).message);
      return null; // Skip if quote fetch fails
    }
  }

  /**
   * Store Stage A results to database
   */
  async storeResults(candidates: ScoredCandidate[]): Promise<void> {
    if (candidates.length === 0) return;

    const timestamp = new Date();

    // Insert individually to handle errors gracefully
    let stored = 0;
    let skipped = 0;

    for (const c of candidates) {
      try {
        await prisma.stageAScore.create({
          data: {
            symbolId: c.symbolId,
            timestamp,
            technicalScore: c.technicalScore,
            eventScore: c.eventScore > 0 ? c.eventScore : null,
            compositeScore: c.compositeScore,
            indicators: c.indicators as any,
            triggers: c.triggers ? (c.triggers as any) : null,
            passedToStageB: c.compositeScore >= MIN_QUANT_SCORE_FOR_LLM,
          },
        });
        stored++;
      } catch (error) {
        // Skip duplicates or invalid records silently
        skipped++;
      }
    }

    console.log(`💾 [Stage A] Stored ${stored}/${candidates.length} score records (${skipped} skipped)`);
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
