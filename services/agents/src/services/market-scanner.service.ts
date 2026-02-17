import 'dotenv/config';
import { rateLimiter } from './rate-limiter.service.js';
import { universeBuilder, UniverseBuilderResult } from './universe-builder.service.js';
import { FinnhubService, Quote } from './finnhub.service.js';
import { TechnicalIndicatorsService } from './technical-indicators.service.js';
import { quoteMicroIndicators } from './quote-micro-indicators.service.js';
import { scanSessionService } from './scan-session.service.js';
import { prismaClient as prisma } from '../lib/prisma.js';

/**
 * Multi-Tier Market Scanner
 *
 * Maximizes symbol coverage using time-based API budget (60 req/min).
 *
 * Tier 1 (Wide & Cheap): Quote-only scan for hundreds of symbols
 * Tier 2 (Deep & Selective): Candles + indicators for top candidates
 * Tier 3 (LLM): AI analysis for top 20-50 symbols only
 *
 * Priority: Pinned > Hot > Discovery pool
 */

export interface Tier1Result {
  symbol: string;
  symbolId: string;
  quote: Quote;
  preliminaryScore: number;  // 0-100 based on quote data
  features: {
    priceChangePct: number;
    volumeRatio?: number;
    gapPct?: number;
  };
  tier: 'TIER1' | 'TIER2';
  timestamp: Date;
}

export interface Tier2Result extends Omit<Tier1Result, 'tier'> {
  indicators: {
    rsi?: number;
    macd?: {
      macd: number;
      signal: number;
      histogram: number;
    };
    ema?: {
      ema9: number;
      ema21: number;
      crossover?: 'BULLISH' | 'BEARISH';
    };
    vwap?: number;
  };
  detailedScore: number;  // 0-100 with full technical analysis
  tier: 'TIER2';
}

export interface ScanMetrics {
  cycleWindowMinutes: number;
  totalBudget: number;               // Total requests available in cycle window
  requestsUsed: number;              // Requests used in this scan
  requestsUsedLastMinute: number;    // Requests in last 60 seconds
  requestsRemaining: number;         // Budget remaining for this window

  symbolsScannedTotal: number;
  tier1Count: number;                // Symbols scanned with quote only
  tier2Count: number;                // Symbols scanned with candles
  tier3LlmCount: number;             // Symbols sent to LLM

  pinnedScanned: number;
  hotScanned: number;
  discoveryScanned: number;

  averageTier1ScoreMs: number;
  averageTier2ScoreMs: number;

  utilizationPct: number;            // % of budget used
}

export interface MultiTierScanSession {
  sessionId: string;
  startTime: Date;
  endTime?: Date;

  tier1Results: Tier1Result[];
  tier2Results: Tier2Result[];
  llmQualified: string[];            // Symbols sent to LLM

  metrics: ScanMetrics;
  rateLimitStatus: {
    available: number;
    capacity: number;
    utilizationPct: number;
  };
}

export class MarketScannerService {
  private finnhubService: FinnhubService;
  private technicalService: TechnicalIndicatorsService;

  // Configuration
  private readonly CYCLE_WINDOW_MINUTES = parseInt(process.env.SCAN_CYCLE_MINUTES || '15', 10);
  private readonly FINNHUB_RATE_LIMIT = 60; // requests per minute
  private readonly SAFE_RATE_LIMIT = 55; // Safety margin: 55 req/min to avoid bursts
  private readonly TIER2_ENABLED = process.env.TIER2_ENABLED !== 'false'; // Default true for backwards compat
  private readonly TIER2_SCORE_THRESHOLD = parseInt(process.env.TIER2_SCORE_THRESHOLD || '55', 10);
  private readonly TIER2_TOP_PCT = parseFloat(process.env.TIER2_TOP_PCT || '0.20'); // Top 20%
  private readonly LLM_COUNT = parseInt(process.env.TOP_N_TO_LLM || '30', 10);

  // Metrics tracking
  private metricsWindow: {
    windowStartTime: Date;
    requestTimestamps: Date[];
    tier1Scans: Tier1Result[];
    tier2Scans: Tier2Result[];
    llmSymbols: string[];
  } = {
    windowStartTime: new Date(),
    requestTimestamps: [],
    tier1Scans: [],
    tier2Scans: [],
    llmSymbols: [],
  };

  constructor() {
    this.finnhubService = new FinnhubService();
    this.technicalService = new TechnicalIndicatorsService();
  }

  /**
   * Main entry point: Time-sliced multi-tier scan
   * Spreads requests across the cycle window to avoid rate limit bursts
   */
  async scanUniverse(): Promise<MultiTierScanSession> {
    console.log('📡 Multi-Tier Scanner: Starting time-sliced scan...');
    const sessionId = `scan_${Date.now()}`;
    const startTime = new Date();

    // Reset metrics window if needed
    this.resetMetricsIfNewWindow();

    // Step 1: Get current universe (pinned + hot)
    const universe = await universeBuilder.getCurrentUniverse();
    if (!universe) {
      throw new Error('No universe available. Run UniverseBuilder first.');
    }

    // Step 2: Build priority queue (Pinned > Hot > Discovery)
    const priorityQueue = await this.buildPriorityQueue(universe);
    const discoveryCount = priorityQueue.length - universe.pinnedSymbols.length - universe.hotSymbols.length;
    console.log(`📊 Priority queue: ${priorityQueue.length} symbols total`);
    console.log(`   └─ ${universe.pinnedSymbols.length} pinned + ${universe.hotSymbols.length} hot + ${discoveryCount} discovery`);

    // Step 3: Calculate sustainable scan budget
    // Use SAFE_RATE_LIMIT (55/min) to leave safety margin
    const sustainablePerCycle = this.SAFE_RATE_LIMIT * this.CYCLE_WINDOW_MINUTES; // ~825 requests per 15-min cycle
    const tier1Budget = Math.min(priorityQueue.length, sustainablePerCycle);

    console.log(`💰 Sustainable budget: ${tier1Budget} requests across ${this.CYCLE_WINDOW_MINUTES}-min window`);
    console.log(`   Rate: ${this.SAFE_RATE_LIMIT} req/min (strict pacing to avoid bursts)`);

    // Step 4: Start scan session tracking
    await scanSessionService.startSession(tier1Budget);

    // Step 5: TIER 1 - Time-sliced scan with quote-only (strict 1 req/sec pacing)
    const tier1Results = await this.runTier1Scan(priorityQueue, tier1Budget);

    // Calculate score distribution
    const scores = tier1Results.map(r => r.preliminaryScore);
    const avgScore = scores.length > 0 ? scores.reduce((sum, s) => sum + s, 0) / scores.length : 0;
    const minScore = scores.length > 0 ? Math.min(...scores) : 0;
    const maxScore = scores.length > 0 ? Math.max(...scores) : 0;

    console.log(`✅ Tier 1: Scanned ${tier1Results.length} symbols with quote-only`);
    console.log(`   Score range: ${minScore.toFixed(0)}-${maxScore.toFixed(0)} (avg: ${avgScore.toFixed(1)})`);

    // Step 5: TIER 2 - Deep scan with candles for top candidates
    let tier2Results: Tier2Result[] = [];
    if (this.TIER2_ENABLED) {
      const tier2Candidates = this.selectTier2Candidates(tier1Results);
      const tier2Budget = Math.floor(remainingBudget * 0.10); // Use 10% for Tier 2 (limited by API tier)
      tier2Results = await this.runTier2Scan(tier2Candidates, tier2Budget);
      console.log(`✅ Tier 2: Deep scanned ${tier2Results.length} symbols with candles`);
    } else {
      console.log(`⏭️  Tier 2: Disabled (quote-only mode, no candles API calls)`);
    }

    // Step 6: TIER 3 - LLM analysis (handled by signal-analysis.worker)
    // Fallback: If Tier2 fails (e.g., API tier limitation), use Tier1 results
    const llmQualified = tier2Results.length > 0
      ? this.selectLlmCandidates(tier2Results, universe.pinnedSymbols)
      : this.selectLlmCandidatesFromTier1(tier1Results, universe.pinnedSymbols);
    console.log(`🤖 Tier 3: ${llmQualified.length} symbols qualified for LLM analysis${tier2Results.length === 0 ? ' (from Tier1)' : ''}`);

    const endTime = new Date();
    const durationMs = endTime.getTime() - startTime.getTime();

    // Step 7: Calculate metrics
    const totalBudget = this.FINNHUB_RATE_LIMIT * this.CYCLE_WINDOW_MINUTES;
    const metrics = this.calculateMetrics(tier1Results, tier2Results, llmQualified, totalBudget);

    // Step 8: Get rate limit status
    const rateLimitStatus = rateLimiter.getStatus('finnhub');

    const session: MultiTierScanSession = {
      sessionId,
      startTime,
      endTime,
      tier1Results,
      tier2Results,
      llmQualified,
      metrics,
      rateLimitStatus: rateLimitStatus || { available: 0, capacity: 60, utilizationPct: 0 },
    };

    console.log(`✅ Scan complete in ${(durationMs / 1000).toFixed(1)}s`);
    console.log(`   Tier 1: ${metrics.tier1Count} symbols`);
    console.log(`   Tier 2: ${metrics.tier2Count} symbols`);
    console.log(`   LLM: ${metrics.tier3LlmCount} symbols`);
    console.log(`   Budget used: ${metrics.requestsUsed}/${metrics.totalBudget} (${metrics.utilizationPct.toFixed(1)}%)`);

    // Step 9: Complete scan session
    await scanSessionService.completeSession(true);

    // Step 10: Persist session
    await this.persistScanSession(session);

    return session;
  }

  /**
   * Build priority queue: Pinned > Hot > Discovery
   */
  private async buildPriorityQueue(universe: UniverseBuilderResult): Promise<string[]> {
    const queue: string[] = [];

    // Priority 1: Pinned symbols (owned positions, never forget!)
    queue.push(...universe.pinnedSymbols);

    // Priority 2: Hot symbols (by descending hotness)
    const hotSymbols = universe.hotSymbols
      .sort((a, b) => b.hotnessScore - a.hotnessScore)
      .map(h => h.symbol);
    queue.push(...hotSymbols);

    // Priority 3: Discovery pool (all active symbols not already in queue)
    const allSymbols = await prisma.symbol.findMany({
      where: { isActive: true },
      select: { symbol: true },
    });

    const queueSet = new Set(queue);
    const discoveryPool = allSymbols
      .map(s => s.symbol)
      .filter(s => !queueSet.has(s));

    queue.push(...discoveryPool);

    return queue;
  }

  /**
   * TIER 1: Time-sliced scan with strict rate limiting (1 req/sec pacing)
   * Scans symbols continuously across the cycle window without bursts
   */
  private async runTier1Scan(symbols: string[], budget: number): Promise<Tier1Result[]> {
    const maxToScan = Math.min(symbols.length, budget);
    console.log(`🔍 Tier 1: Time-sliced scan of ${maxToScan} symbols (strict 1 req/sec pacing)...`);
    console.log(`   Queue size: ${symbols.length}, Budget: ${budget}`);

    const results: Tier1Result[] = [];
    const symbolsToScan = symbols.slice(0, budget);

    let scannedCount = 0;
    const totalSymbols = symbolsToScan.length;

    for (const symbolStr of symbolsToScan) {
      try {
        const startTime = Date.now();

        // Get symbol record
        const symbol = await prisma.symbol.findUnique({
          where: { symbol: symbolStr },
        });

        if (!symbol) {
          scannedCount++;
          continue;
        }

        // STRICT PACING: Wait for token (enforces 1 req/sec, no bursts)
        await rateLimiter.waitForTokens('finnhub', 1);
        this.metricsWindow.requestTimestamps.push(new Date());

        // Fetch quote (1 API request)
        const quote = await this.finnhubService.getQuote(symbolStr);

        // Store quote snapshot for micro-indicators (Redis only, no API call)
        await quoteMicroIndicators.storeSnapshot(symbolStr, quote);

        // Get cached bars if available (database only, no API call)
        const cachedBars = await prisma.marketBar.findMany({
          where: {
            symbolId: symbol.id,
            timeframe: '1d',
          },
          orderBy: { timestamp: 'desc' },
          take: 20,
        });

        // Compute preliminary score from quote + cached data
        const preliminaryScore = this.computeTier1Score(quote, cachedBars);

        const tier1Time = Date.now() - startTime;

        const result: Tier1Result = {
          symbol: symbolStr,
          symbolId: symbol.id,
          quote,
          preliminaryScore,
          features: {
            priceChangePct: quote.dp,
            volumeRatio: this.estimateVolumeRatio(cachedBars, quote),
            gapPct: ((quote.o - quote.pc) / quote.pc) * 100,
          },
          tier: 'TIER1',
          timestamp: new Date(),
        };

        results.push(result);
        this.metricsWindow.tier1Scans.push(result);

        scannedCount++;

        // Update session progress every 10 symbols
        if (scannedCount % 10 === 0) {
          await scanSessionService.updateProgress({
            symbolsScanned: scannedCount,
            tier1Count: results.length,
          });
          console.log(`   ⏳ Progress: ${scannedCount}/${totalSymbols} (${((scannedCount/totalSymbols)*100).toFixed(0)}%)`);
        }

      } catch (error: any) {
        console.error(`  ❌ Tier 1 failed for ${symbolStr}:`, error.message);
        scannedCount++;
      }
    }

    // Final progress update
    await scanSessionService.updateProgress({
      symbolsScanned: scannedCount,
      tier1Count: results.length,
    });

    return results;
  }

  /**
   * Compute preliminary score from quote data + cached bars
   *
   * NEW: Uses continuous scoring (0-100) for real dispersion
   * - Quiet stocks: 5-20 points
   * - Normal stocks: 20-40 points
   * - Active stocks: 40-65 points
   * - Hot stocks: 65-90+ points
   */
  private computeTier1Score(quote: Quote, cachedBars: any[]): number {
    let score = 0;

    // 1. Price change momentum (0-35 points) - PRIMARY SIGNAL
    // Continuous scoring: 1% = 7pts, 2% = 14pts, 5% = 35pts
    const absChange = Math.abs(quote.dp);
    const priceScore = Math.min(35, absChange * 7);
    score += priceScore;

    // 2. Directional strength bonus (0-10 points)
    // Reward strong directional moves (breakouts vs chop)
    if (quote.dp > 4) score += 10;       // Strong bullish
    else if (quote.dp < -4) score += 10; // Strong bearish
    else if (quote.dp > 2) score += 6;   // Moderate bullish
    else if (quote.dp < -2) score += 6;  // Moderate bearish
    else if (Math.abs(quote.dp) < 0.3) score -= 5; // Penalty for dead stocks

    // 3. Gap analysis (0-15 points)
    // Continuous scoring: 1% gap = 7.5pts, 2% gap = 15pts
    const gapPct = Math.abs((quote.o - quote.pc) / quote.pc) * 100;
    const gapScore = Math.min(15, gapPct * 7.5);
    score += gapScore;

    // 4. Intraday range/volatility (0-25 points)
    // Continuous scoring: 2% range = 10pts, 5% range = 25pts
    const rangePct = ((quote.h - quote.l) / quote.pc) * 100;
    const rangeScore = Math.min(25, rangePct * 5);
    score += rangeScore;

    // 5. Volume estimation from cached bars (0-20 points)
    if (cachedBars.length >= 10) {
      const volumeRatio = this.estimateVolumeRatio(cachedBars, quote);
      if (volumeRatio !== undefined && volumeRatio > 0.5) {
        // 1.5x volume = 10pts, 2x volume = 20pts, 3x+ = 20pts
        const volumeScore = Math.min(20, (volumeRatio - 0.5) * 13.33);
        score += volumeScore;
      } else if (volumeRatio !== undefined && volumeRatio < 0.3) {
        // Penalty for abnormally low volume (dead stock)
        score -= 10;
      }
    }

    // 6. Price position in daily range (0-10 points)
    // High close in range = bullish, low close = bearish
    if (quote.h !== quote.l) {
      const rangePosition = (quote.c - quote.l) / (quote.h - quote.l);
      if (rangePosition > 0.8 || rangePosition < 0.2) {
        // Strong close near high or low = conviction
        score += 10;
      } else if (rangePosition > 0.6 || rangePosition < 0.4) {
        score += 5;
      }
    }

    return Math.min(100, Math.max(0, score));
  }

  /**
   * Estimate volume ratio from cached data (no API call)
   */
  private estimateVolumeRatio(cachedBars: any[], quote: Quote): number | undefined {
    if (cachedBars.length < 10) return undefined;

    const avgVolume = cachedBars.slice(1, 11).reduce((sum, b) => sum + b.volume, 0) / 10;
    const lastVolume = cachedBars[0]?.volume || 0;

    return avgVolume > 0 ? lastVolume / avgVolume : undefined;
  }

  /**
   * Select candidates for Tier 2 deep scan
   */
  private selectTier2Candidates(tier1Results: Tier1Result[]): Tier1Result[] {
    // Sort by preliminary score
    const sorted = [...tier1Results].sort((a, b) => b.preliminaryScore - a.preliminaryScore);

    // Select top N% OR score >= threshold
    const topNPct = Math.ceil(sorted.length * this.TIER2_TOP_PCT);
    const byThreshold = sorted.filter(r => r.preliminaryScore >= this.TIER2_SCORE_THRESHOLD);

    // Take the larger set
    const count = Math.max(topNPct, byThreshold.length);
    const candidates = sorted.slice(0, count);

    console.log(`📊 Tier 2 selection: ${candidates.length}/${tier1Results.length} symbols (top ${this.TIER2_TOP_PCT * 100}% or score >= ${this.TIER2_SCORE_THRESHOLD})`);

    return candidates;
  }

  /**
   * TIER 2: Deep scan with candles + indicators
   */
  private async runTier2Scan(candidates: Tier1Result[], budget: number): Promise<Tier2Result[]> {
    console.log(`🔬 Tier 2: Deep scanning ${Math.min(candidates.length, budget)} symbols with candles...`);

    const results: Tier2Result[] = [];
    const candidatesToScan = candidates.slice(0, budget);

    for (const tier1 of candidatesToScan) {
      try {
        const startTime = Date.now();

        // Wait for rate limit token (automatically paces requests)
        await rateLimiter.waitForTokens('finnhub', 1);
        this.metricsWindow.requestTimestamps.push(new Date());

        // Fetch candles (1 request)
        const now = Date.now();
        const thirtyDaysAgo = now - 30 * 24 * 60 * 60 * 1000;
        const candleData = await this.finnhubService.getCandles(
          tier1.symbol,
          'D',
          Math.floor(thirtyDaysAgo / 1000),
          Math.floor(now / 1000)
        );

        if (!candleData || !candleData.c || candleData.c.length === 0) {
          console.warn(`  ⚠️ No candle data for ${tier1.symbol}`);
          continue;
        }

        // Transform to OHLCV array
        const bars = candleData.c.map((close: number, idx: number) => ({
          timestamp: new Date(candleData.t[idx] * 1000),
          open: candleData.o[idx],
          high: candleData.h[idx],
          low: candleData.l[idx],
          close,
          volume: candleData.v[idx],
        }));

        // Calculate full technical indicators
        const closePrices = bars.map(b => b.close);
        const rsi = this.technicalService.calculateRSI(closePrices);
        const macd = this.technicalService.calculateMACD(closePrices);
        const ema9 = this.technicalService.calculateEMA(closePrices, 9);
        const ema21 = this.technicalService.calculateEMA(closePrices, 21);
        const vwap = this.technicalService.calculateVWAP(bars);

        const indicators = {
          rsi,
          macd,
          ema: ema9 && ema21 ? {
            ema9,
            ema21,
            crossover: ema9 > ema21 ? 'BULLISH' as const : 'BEARISH' as const,
          } : undefined,
          vwap,
        };

        // Compute detailed score with full indicators
        const detailedScore = this.computeTier2Score(tier1, indicators);

        const tier2Time = Date.now() - startTime;

        const result: Tier2Result = {
          ...tier1,
          indicators,
          detailedScore,
          tier: 'TIER2',
          timestamp: new Date(),
        };

        results.push(result);
        this.metricsWindow.tier2Scans.push(result);

        // Store bars in database for caching
        await this.storeBars(tier1.symbolId, tier1.symbol, bars);

      } catch (error: any) {
        console.error(`  ❌ Tier 2 failed for ${tier1.symbol}:`, error.message);
      }
    }

    return results;
  }

  /**
   * Compute detailed score with full technical indicators
   */
  private computeTier2Score(tier1: Tier1Result, indicators: Tier2Result['indicators']): number {
    let score = tier1.preliminaryScore;

    // RSI signals
    if (indicators.rsi) {
      if (indicators.rsi < 30) score += 15; // Oversold
      else if (indicators.rsi > 70) score += 15; // Overbought
      else if (indicators.rsi >= 45 && indicators.rsi <= 55) score -= 10; // Neutral zone
    }

    // MACD signals
    if (indicators.macd) {
      if (indicators.macd.histogram > 0) score += 10; // Bullish
      else if (indicators.macd.histogram < 0) score -= 5; // Bearish
    }

    // EMA crossover
    if (indicators.ema) {
      if (indicators.ema.crossover === 'BULLISH') score += 10;
      else score -= 5;
    }

    // VWAP position
    if (indicators.vwap) {
      const currentPrice = tier1.quote.c;
      const vwapDist = ((currentPrice - indicators.vwap) / indicators.vwap) * 100;
      if (Math.abs(vwapDist) < 0.5) score += 5; // Near VWAP (potential breakout)
      else if (vwapDist > 2) score += 5; // Above VWAP (strength)
    }

    return Math.min(100, Math.max(0, score));
  }

  /**
   * Select candidates for LLM analysis from Tier1 results (fallback when Tier2 fails)
   */
  private selectLlmCandidatesFromTier1(tier1Results: Tier1Result[], pinnedSymbols: string[]): string[] {
    // Sort by preliminary score
    const sorted = [...tier1Results].sort((a, b) => b.preliminaryScore - a.preliminaryScore);

    // Take top N
    const topN = sorted.slice(0, this.LLM_COUNT).map(r => r.symbol);

    // ALWAYS include pinned symbols if they have concerning scores
    for (const tier1 of tier1Results) {
      if (!pinnedSymbols.includes(tier1.symbol)) continue;
      if (topN.includes(tier1.symbol)) continue;

      // Include if score is very high or very low (potential risk)
      if (tier1.preliminaryScore >= 70 || tier1.preliminaryScore <= 20) {
        topN.push(tier1.symbol);
        console.log(`⚠️ Added pinned symbol ${tier1.symbol} to LLM set (score: ${tier1.preliminaryScore})`);
      }
    }

    this.metricsWindow.llmSymbols.push(...topN);

    return topN;
  }

  /**
   * Select candidates for LLM analysis (Tier 3)
   */
  private selectLlmCandidates(tier2Results: Tier2Result[], pinnedSymbols: string[]): string[] {
    // Sort by detailed score
    const sorted = [...tier2Results].sort((a, b) => b.detailedScore - a.detailedScore);

    // Take top N
    const topN = sorted.slice(0, this.LLM_COUNT).map(r => r.symbol);

    // ALWAYS include pinned symbols if they show risk signals
    for (const tier2 of tier2Results) {
      if (!pinnedSymbols.includes(tier2.symbol)) continue;
      if (topN.includes(tier2.symbol)) continue;

      // Check for risk signals (RSI extreme, EMA reversal, etc.)
      const hasRisk =
        (tier2.indicators.rsi && (tier2.indicators.rsi < 25 || tier2.indicators.rsi > 75)) ||
        (tier2.indicators.macd && Math.abs(tier2.indicators.macd.histogram) > 2) ||
        (tier2.indicators.ema && tier2.preliminaryScore < 40);

      if (hasRisk) {
        topN.push(tier2.symbol);
        console.log(`⚠️ Added pinned symbol ${tier2.symbol} to LLM set due to risk signals`);
      }
    }

    this.metricsWindow.llmSymbols.push(...topN);

    return topN;
  }

  /**
   * Store bars in database for caching
   */
  private async storeBars(symbolId: string, symbolStr: string, bars: any[]): Promise<void> {
    try {
      const barData = bars.map(bar => ({
        symbolId,
        timeframe: '1d',
        timestamp: bar.timestamp,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: bar.volume,
      }));

      await prisma.marketBar.createMany({
        data: barData,
        skipDuplicates: true,
      });
    } catch (error) {
      // Silent fail - caching is optional
    }
  }

  /**
   * Check if we can make another request within rate limit
   */
  private async canMakeRequest(): Promise<boolean> {
    return rateLimiter.canMakeRequests('finnhub', 1);
  }

  /**
   * Consume a request from the budget
   */
  private async consumeRequest(): Promise<void> {
    await rateLimiter.consumeTokens('finnhub', 1);
    this.metricsWindow.requestTimestamps.push(new Date());
  }

  /**
   * Reset metrics window if we've moved to a new cycle
   */
  private resetMetricsIfNewWindow(): void {
    const now = new Date();
    const windowAgeMs = now.getTime() - this.metricsWindow.windowStartTime.getTime();
    const windowAgeMinutes = windowAgeMs / (1000 * 60);

    if (windowAgeMinutes >= this.CYCLE_WINDOW_MINUTES) {
      console.log(`🔄 Resetting metrics window (${windowAgeMinutes.toFixed(1)} minutes old)`);
      this.metricsWindow = {
        windowStartTime: now,
        requestTimestamps: [],
        tier1Scans: [],
        tier2Scans: [],
        llmSymbols: [],
      };
    }
  }

  /**
   * Calculate comprehensive metrics
   */
  private calculateMetrics(
    tier1Results: Tier1Result[],
    tier2Results: Tier2Result[],
    llmQualified: string[],
    totalBudget: number
  ): ScanMetrics {
    const now = new Date();
    const oneMinuteAgo = new Date(now.getTime() - 60 * 1000);

    // Requests in last minute
    const requestsLastMinute = this.metricsWindow.requestTimestamps.filter(
      t => t.getTime() >= oneMinuteAgo.getTime()
    ).length;

    // Total requests used in window
    const requestsUsed = this.metricsWindow.requestTimestamps.length;

    // Count by priority (estimate based on position in results)
    const pinnedScanned = tier1Results.filter(r => r.preliminaryScore >= 50).length; // Estimate
    const hotScanned = tier1Results.length - pinnedScanned;
    const discoveryScanned = 0; // Would need to track separately

    return {
      cycleWindowMinutes: this.CYCLE_WINDOW_MINUTES,
      totalBudget,
      requestsUsed,
      requestsUsedLastMinute: requestsLastMinute,
      requestsRemaining: totalBudget - requestsUsed,

      symbolsScannedTotal: tier1Results.length,
      tier1Count: tier1Results.length,
      tier2Count: tier2Results.length,
      tier3LlmCount: llmQualified.length,

      pinnedScanned,
      hotScanned,
      discoveryScanned,

      averageTier1ScoreMs: 150, // Estimate, would need timing
      averageTier2ScoreMs: 500, // Estimate

      utilizationPct: (requestsUsed / totalBudget) * 100,
    };
  }

  /**
   * Persist scan session to database
   */
  private async persistScanSession(session: MultiTierScanSession): Promise<void> {
    try {
      await prisma.eventLog.create({
        data: {
          level: 'INFO',
          category: 'MARKET_DATA',
          message: `Multi-tier scan session ${session.sessionId} completed`,
          metadata: {
            type: 'multi_tier_scan_session',
            sessionId: session.sessionId,
            metrics: session.metrics as any,
            rateLimitStatus: session.rateLimitStatus as any,
            tier1Count: session.tier1Results.length,
            tier2Count: session.tier2Results.length,
            llmCount: session.llmQualified.length,
          } as any,
        },
      });

      console.log('💾 Scan session persisted to event log');
    } catch (error) {
      console.error('Failed to persist scan session:', error);
    }
  }

  /**
   * Get current metrics
   */
  async getCurrentMetrics(): Promise<ScanMetrics> {
    const totalBudget = this.FINNHUB_RATE_LIMIT * this.CYCLE_WINDOW_MINUTES;
    return this.calculateMetrics(
      this.metricsWindow.tier1Scans,
      this.metricsWindow.tier2Scans,
      this.metricsWindow.llmSymbols,
      totalBudget
    );
  }

  /**
   * Get window start time (for calculating next reset)
   */
  getWindowStartTime(): Date {
    return this.metricsWindow.windowStartTime;
  }

  /**
   * Get scanner statistics
   */
  async getScannerStats(): Promise<{
    currentWindow: ScanMetrics;
    rateLimitStatus: any;
    recentSessions: any[];
  }> {
    const currentWindow = await this.getCurrentMetrics();
    const rateLimitStatus = rateLimiter.getStatus('finnhub');

    const recentSessions = await prisma.eventLog.findMany({
      where: {
        category: 'MARKET_DATA',
        metadata: {
          path: ['type'],
          equals: 'multi_tier_scan_session',
        },
      },
      orderBy: { timestamp: 'desc' },
      take: 10,
    });

    return {
      currentWindow,
      rateLimitStatus,
      recentSessions: recentSessions.map(log => log.metadata),
    };
  }
}

// Singleton instance
export const marketScanner = new MarketScannerService();
