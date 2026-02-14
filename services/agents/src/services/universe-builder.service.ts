import 'dotenv/config';
import { rateLimiter } from './rate-limiter.service.js';
import { FinnhubService } from './finnhub.service.js';
import { TechnicalIndicatorsService } from './technical-indicators.service.js';
import { prismaClient as prisma } from '../lib/prisma.js';

/**
 * Universe Builder Agent
 *
 * Discovers "hot" stocks using multiple strategies:
 * - Movers/Price Action (top gainers/losers)
 * - Unusual Volume (volume spikes, relative volume)
 * - News-driven (fresh headlines, high-impact keywords)
 * - Volatility/Breakout setups (ATR spikes, Bollinger squeezes, VWAP crosses)
 */

export interface HotSymbolCandidate {
  symbol: string;
  name: string;
  exchange: string;
  hotnessScore: number;        // 0-100 composite score
  technicalScore: number;       // 0-100 base score
  eventBoost: number;           // 0-20 bonus from events
  discoveryStrategies: string[]; // Which strategies found it
  features: {
    priceChangePct?: number;
    relativeVolume?: number;
    atrPct?: number;
    freshNewsCount?: number;
    vwapCross?: boolean;
    bollingerSqueeze?: boolean;
  };
  discoveryMeta: {
    sources: string[];
    timestamps: Record<string, Date>;
    confidence: number;  // 0-1
  };
}

export interface UniverseBuilderResult {
  timestamp: Date;
  pinnedSymbols: string[];      // Owned positions + watchlist
  hotSymbols: HotSymbolCandidate[];
  totalSymbols: number;
  stats: {
    moversFound: number;
    volumeSpikesFound: number;
    newsTriggersFound: number;
    volatilityBreakoutsFound: number;
    averageHotnessScore: number;
  };
}

export class UniverseBuilderService {
  private finnhubService: FinnhubService;
  private technicalService: TechnicalIndicatorsService;

  // Configuration (from env or defaults)
  private readonly MOVERS_TOP_N = parseInt(process.env.UNIVERSE_MOVERS_TOP_N || '50', 10);
  private readonly VOLUME_SPIKE_THRESHOLD = parseFloat(process.env.UNIVERSE_VOLUME_THRESHOLD || '2.0');
  private readonly NEWS_HOURS_LOOKBACK = parseInt(process.env.UNIVERSE_NEWS_HOURS || '24', 10);
  private readonly ATR_SPIKE_THRESHOLD = parseFloat(process.env.UNIVERSE_ATR_THRESHOLD || '1.5');
  private readonly MIN_HOTNESS_SCORE = parseInt(process.env.UNIVERSE_MIN_HOTNESS || '40', 10);
  private readonly MAX_HOT_SYMBOLS = parseInt(process.env.UNIVERSE_MAX_HOT_SYMBOLS || '100', 10);

  // High-impact news keywords
  private readonly HIGH_IMPACT_KEYWORDS = [
    'earnings', 'guidance', 'acquisition', 'merger', 'fda', 'approval',
    'lawsuit', 'downgrade', 'upgrade', 'buyout', 'bankruptcy', 'patent',
    'breakthrough', 'scandal', 'ceo', 'executive', 'dividend', 'split'
  ];

  constructor() {
    this.finnhubService = new FinnhubService();
    this.technicalService = new TechnicalIndicatorsService();
  }

  /**
   * Main entry point: Build dynamic universe
   */
  async buildUniverse(): Promise<UniverseBuilderResult> {
    console.log('🔍 Universe Builder: Starting hot stock discovery...');
    const startTime = Date.now();

    // Step 1: Get pinned symbols (never forget owned positions)
    const pinnedSymbols = await this.getPinnedSymbols();
    console.log(`📌 Pinned symbols: ${pinnedSymbols.length}`);

    // Step 2: Run discovery strategies in parallel
    const [
      movers,
      volumeSpikes,
      newsTriggered,
      volatilityBreakouts,
    ] = await Promise.allSettled([
      this.findMovers(),
      this.findVolumeSpikes(),
      this.findNewsTriggered(),
      this.findVolatilityBreakouts(),
    ]);

    // Step 3: Merge and deduplicate candidates
    const allCandidates = new Map<string, HotSymbolCandidate>();

    this.mergeCandidates(allCandidates, this.extractResults(movers), 'MOVERS');
    this.mergeCandidates(allCandidates, this.extractResults(volumeSpikes), 'VOLUME');
    this.mergeCandidates(allCandidates, this.extractResults(newsTriggered), 'NEWS');
    this.mergeCandidates(allCandidates, this.extractResults(volatilityBreakouts), 'VOLATILITY');

    // Step 4: Filter by minimum hotness score and limit
    const hotSymbols = Array.from(allCandidates.values())
      .filter(c => c.hotnessScore >= this.MIN_HOTNESS_SCORE)
      .sort((a, b) => b.hotnessScore - a.hotnessScore)
      .slice(0, this.MAX_HOT_SYMBOLS);

    // Step 5: Persist to database
    await this.persistUniverse(pinnedSymbols, hotSymbols);

    const duration = Date.now() - startTime;
    console.log(`✅ Universe built in ${duration}ms: ${hotSymbols.length} hot symbols, ${pinnedSymbols.length} pinned`);

    const stats = {
      moversFound: this.extractResults(movers).length,
      volumeSpikesFound: this.extractResults(volumeSpikes).length,
      newsTriggersFound: this.extractResults(newsTriggered).length,
      volatilityBreakoutsFound: this.extractResults(volatilityBreakouts).length,
      averageHotnessScore: hotSymbols.reduce((sum, c) => sum + c.hotnessScore, 0) / hotSymbols.length || 0,
    };

    return {
      timestamp: new Date(),
      pinnedSymbols,
      hotSymbols,
      totalSymbols: pinnedSymbols.length + hotSymbols.length,
      stats,
    };
  }

  /**
   * Strategy A: Movers / Price Action
   * Find top gainers and losers
   */
  private async findMovers(): Promise<HotSymbolCandidate[]> {
    console.log('🚀 Finding movers (top gainers/losers)...');

    // Wait for rate limit tokens
    await rateLimiter.waitForTokens('finnhub', 2); // Need 2 calls: gainers + losers

    try {
      // Get active market movers from our universe
      const symbols = await prisma.symbol.findMany({
        where: { isActive: true },
        take: 500, // Scan top 500 liquid stocks
      });

      const candidates: HotSymbolCandidate[] = [];

      // Calculate price changes for all symbols (batch)
      for (const symbol of symbols) {
        const bars = await prisma.marketBar.findMany({
          where: {
            symbolId: symbol.id,
            timeframe: '1d',
          },
          orderBy: { timestamp: 'desc' },
          take: 2,
        });

        if (bars.length < 2) continue;

        const current = bars[0];
        const previous = bars[1];
        const priceChangePct = ((current.close - previous.close) / previous.close) * 100;

        // Strong movers: ±3% or more
        if (Math.abs(priceChangePct) >= 3.0) {
          const technicalScore = Math.min(100, Math.abs(priceChangePct) * 10); // Scale to 0-100
          const eventBoost = Math.abs(priceChangePct) >= 5 ? 10 : 5; // Extra boost for >5% moves

          candidates.push({
            symbol: symbol.symbol,
            name: symbol.name,
            exchange: symbol.exchange,
            hotnessScore: technicalScore + eventBoost,
            technicalScore,
            eventBoost,
            discoveryStrategies: ['MOVERS'],
            features: { priceChangePct },
            discoveryMeta: {
              sources: ['price_action'],
              timestamps: { discovered: new Date() },
              confidence: Math.abs(priceChangePct) / 10, // Higher % = higher confidence
            },
          });
        }
      }

      console.log(`  Found ${candidates.length} movers`);
      return candidates.sort((a, b) => b.hotnessScore - a.hotnessScore).slice(0, this.MOVERS_TOP_N);
    } catch (error) {
      console.error('Error finding movers:', error);
      return [];
    }
  }

  /**
   * Strategy B: Unusual Volume
   * Find volume spikes vs historical average
   */
  private async findVolumeSpikes(): Promise<HotSymbolCandidate[]> {
    console.log('📊 Finding volume spikes...');

    try {
      const symbols = await prisma.symbol.findMany({
        where: { isActive: true },
        take: 500,
      });

      const candidates: HotSymbolCandidate[] = [];

      for (const symbol of symbols) {
        // Get recent bars
        const bars = await prisma.marketBar.findMany({
          where: {
            symbolId: symbol.id,
            timeframe: '5m',
          },
          orderBy: { timestamp: 'desc' },
          take: 21, // Current + 20 historical
        });

        if (bars.length < 21) continue;

        const currentVolume = bars[0].volume;
        const historicalBars = bars.slice(1, 21);
        const avgVolume = historicalBars.reduce((sum, b) => sum + b.volume, 0) / historicalBars.length;

        const relativeVolume = avgVolume > 0 ? currentVolume / avgVolume : 0;

        // Volume spike detected
        if (relativeVolume >= this.VOLUME_SPIKE_THRESHOLD) {
          const technicalScore = Math.min(100, (relativeVolume - 1) * 25); // Scale to 0-100
          const eventBoost = relativeVolume >= 3.0 ? 15 : 8; // Extra boost for 3x+ volume

          candidates.push({
            symbol: symbol.symbol,
            name: symbol.name,
            exchange: symbol.exchange,
            hotnessScore: technicalScore + eventBoost,
            technicalScore,
            eventBoost,
            discoveryStrategies: ['VOLUME'],
            features: { relativeVolume },
            discoveryMeta: {
              sources: ['volume_spike'],
              timestamps: { discovered: new Date() },
              confidence: Math.min(1.0, relativeVolume / 5.0),
            },
          });
        }
      }

      console.log(`  Found ${candidates.length} volume spikes`);
      return candidates.sort((a, b) => b.hotnessScore - a.hotnessScore).slice(0, 50);
    } catch (error) {
      console.error('Error finding volume spikes:', error);
      return [];
    }
  }

  /**
   * Strategy C: News-driven
   * Find symbols with fresh, high-impact news
   */
  private async findNewsTriggered(): Promise<HotSymbolCandidate[]> {
    console.log('📰 Finding news-triggered symbols...');

    try {
      const cutoffTime = new Date(Date.now() - this.NEWS_HOURS_LOOKBACK * 60 * 60 * 1000);

      // Get symbols with recent news
      const recentNews = await prisma.newsItem.findMany({
        where: {
          publishedAt: { gte: cutoffTime },
        },
        include: { symbol: true },
        orderBy: { publishedAt: 'desc' },
      });

      // Group by symbol
      const newsBySymbol = new Map<string, typeof recentNews>();
      for (const news of recentNews) {
        const key = news.symbol.symbol;
        if (!newsBySymbol.has(key)) {
          newsBySymbol.set(key, []);
        }
        newsBySymbol.get(key)!.push(news);
      }

      const candidates: HotSymbolCandidate[] = [];

      for (const [symbolStr, newsItems] of newsBySymbol.entries()) {
        if (newsItems.length === 0) continue;

        const symbol = newsItems[0].symbol;

        // Count high-impact keywords
        let highImpactCount = 0;
        for (const news of newsItems) {
          const text = (news.title + ' ' + (news.source || '')).toLowerCase();
          for (const keyword of this.HIGH_IMPACT_KEYWORDS) {
            if (text.includes(keyword)) {
              highImpactCount++;
              break; // One hit per article
            }
          }
        }

        // Score based on news count and impact
        const freshNewsCount = newsItems.length;
        const technicalScore = Math.min(100, freshNewsCount * 15 + highImpactCount * 10);
        const eventBoost = highImpactCount > 0 ? 12 : 6;

        if (technicalScore + eventBoost >= this.MIN_HOTNESS_SCORE) {
          candidates.push({
            symbol: symbol.symbol,
            name: symbol.name,
            exchange: symbol.exchange,
            hotnessScore: technicalScore + eventBoost,
            technicalScore,
            eventBoost,
            discoveryStrategies: ['NEWS'],
            features: { freshNewsCount },
            discoveryMeta: {
              sources: ['news_trigger'],
              timestamps: { discovered: new Date() },
              confidence: Math.min(1.0, (freshNewsCount + highImpactCount) / 10),
            },
          });
        }
      }

      console.log(`  Found ${candidates.length} news-triggered symbols`);
      return candidates.sort((a, b) => b.hotnessScore - a.hotnessScore).slice(0, 50);
    } catch (error) {
      console.error('Error finding news-triggered symbols:', error);
      return [];
    }
  }

  /**
   * Strategy D: Volatility / Breakout setups
   * Find ATR spikes, Bollinger squeezes, VWAP crosses
   */
  private async findVolatilityBreakouts(): Promise<HotSymbolCandidate[]> {
    console.log('⚡ Finding volatility breakouts...');

    try {
      const symbols = await prisma.symbol.findMany({
        where: { isActive: true },
        take: 500,
      });

      const candidates: HotSymbolCandidate[] = [];

      for (const symbol of symbols) {
        const bars = await prisma.marketBar.findMany({
          where: {
            symbolId: symbol.id,
            timeframe: '1h',
          },
          orderBy: { timestamp: 'desc' },
          take: 50,
        });

        if (bars.length < 50) continue;

        // Calculate indicators
        const closePrices = bars.map(b => b.close);
        const rsi = this.technicalService.calculateRSI(closePrices);
        const bollinger = this.technicalService.calculateBollingerBands(closePrices);
        const vwap = this.technicalService.calculateVWAP(bars);

        if (!bollinger || !vwap) continue;

        // Calculate ATR manually
        const atrPeriod = 14;
        if (bars.length < atrPeriod + 1) continue;

        const trs: number[] = [];
        for (let i = 1; i < bars.length; i++) {
          const tr = Math.max(
            bars[i].high - bars[i].low,
            Math.abs(bars[i].high - bars[i - 1].close),
            Math.abs(bars[i].low - bars[i - 1].close)
          );
          trs.push(tr);
        }

        const currentATR = trs.slice(-atrPeriod).reduce((sum, tr) => sum + tr, 0) / atrPeriod;
        const historicalATRValues = trs.slice(-28, -atrPeriod);
        const avgHistoricalATR = historicalATRValues.length > 0
          ? historicalATRValues.reduce((sum, v) => sum + v, 0) / historicalATRValues.length
          : currentATR;
        const atrRatio = avgHistoricalATR > 0 ? currentATR / avgHistoricalATR : 1;
        const atrPct = (currentATR / bars[0].close) * 100;

        // Bollinger squeeze detection (bandwidth < 2%)
        const bbBandwidth = ((bollinger.upper - bollinger.lower) / bollinger.middle) * 100;
        const bollingerSqueeze = bbBandwidth < 2.0;

        // VWAP cross detection
        const currentPrice = bars[0].close;
        const previousPrice = bars[1].close;
        const vwapCross = (previousPrice < vwap && currentPrice > vwap) || (previousPrice > vwap && currentPrice < vwap);

        // Score volatility signals
        let technicalScore = 0;
        let eventBoost = 0;
        const sources: string[] = [];

        if (atrRatio >= this.ATR_SPIKE_THRESHOLD) {
          technicalScore += Math.min(40, (atrRatio - 1) * 30);
          eventBoost += 8;
          sources.push('atr_spike');
        }

        if (bollingerSqueeze) {
          technicalScore += 30;
          eventBoost += 5;
          sources.push('bollinger_squeeze');
        }

        if (vwapCross) {
          technicalScore += 20;
          eventBoost += 7;
          sources.push('vwap_cross');
        }

        if (sources.length > 0 && technicalScore + eventBoost >= this.MIN_HOTNESS_SCORE) {
          candidates.push({
            symbol: symbol.symbol,
            name: symbol.name,
            exchange: symbol.exchange,
            hotnessScore: technicalScore + eventBoost,
            technicalScore,
            eventBoost,
            discoveryStrategies: ['VOLATILITY'],
            features: { atrPct, bollingerSqueeze, vwapCross },
            discoveryMeta: {
              sources,
              timestamps: { discovered: new Date() },
              confidence: sources.length / 3, // More signals = higher confidence
            },
          });
        }
      }

      console.log(`  Found ${candidates.length} volatility breakouts`);
      return candidates.sort((a, b) => b.hotnessScore - a.hotnessScore).slice(0, 50);
    } catch (error) {
      console.error('Error finding volatility breakouts:', error);
      return [];
    }
  }

  /**
   * Get pinned symbols (owned positions + watchlist)
   */
  private async getPinnedSymbols(): Promise<string[]> {
    const pinned = await prisma.pinnedSymbol.findMany({
      include: { symbol: true },
      orderBy: { priority: 'desc' },
    });

    return pinned.map(p => p.symbol.symbol);
  }

  /**
   * Merge candidates from different strategies
   */
  private mergeCandidates(
    map: Map<string, HotSymbolCandidate>,
    candidates: HotSymbolCandidate[],
    strategyName: string
  ): void {
    for (const candidate of candidates) {
      const existing = map.get(candidate.symbol);

      if (!existing) {
        map.set(candidate.symbol, candidate);
      } else {
        // Symbol found by multiple strategies - boost score and merge metadata
        existing.hotnessScore = Math.min(100, existing.hotnessScore + candidate.hotnessScore * 0.3);
        existing.eventBoost = Math.min(20, existing.eventBoost + candidate.eventBoost * 0.5);
        existing.discoveryStrategies.push(strategyName);
        existing.discoveryMeta.sources.push(...candidate.discoveryMeta.sources);
        existing.discoveryMeta.confidence = Math.min(1.0, existing.discoveryMeta.confidence + 0.2);

        // Merge features
        Object.assign(existing.features, candidate.features);
      }
    }
  }

  /**
   * Extract results from Promise.allSettled
   */
  private extractResults(result: PromiseSettledResult<HotSymbolCandidate[]>): HotSymbolCandidate[] {
    if (result.status === 'fulfilled') {
      return result.value;
    }
    console.error('Strategy failed:', result.reason);
    return [];
  }

  /**
   * Persist universe snapshot and hotness scores to database
   */
  private async persistUniverse(pinnedSymbols: string[], hotSymbols: HotSymbolCandidate[]): Promise<void> {
    try {
      // Create universe snapshot
      await prisma.universeSnapshot.create({
        data: {
          pinnedCount: pinnedSymbols.length,
          hotCount: hotSymbols.length,
          totalCount: pinnedSymbols.length + hotSymbols.length,
          payload: {
            pinned: pinnedSymbols,
            hot: hotSymbols.map(h => ({
              symbol: h.symbol,
              hotnessScore: h.hotnessScore,
              strategies: h.discoveryStrategies,
            })),
            metadata: {
              generatedAt: new Date().toISOString(),
              config: {
                moversTopN: this.MOVERS_TOP_N,
                volumeThreshold: this.VOLUME_SPIKE_THRESHOLD,
                newsHours: this.NEWS_HOURS_LOOKBACK,
                minHotness: this.MIN_HOTNESS_SCORE,
              },
            },
          },
        },
      });

      // Store individual hotness scores
      for (const hot of hotSymbols) {
        const symbolRecord = await prisma.symbol.findUnique({
          where: { symbol: hot.symbol },
        });

        if (!symbolRecord) continue;

        await prisma.hotnessScore.create({
          data: {
            symbolId: symbolRecord.id,
            technicalScore: hot.technicalScore,
            eventBoost: hot.eventBoost,
            hotnessScore: hot.hotnessScore,
            features: hot.features,
            discoveryMeta: hot.discoveryMeta,
          },
        });
      }

      console.log('💾 Universe persisted to database');
    } catch (error) {
      console.error('Failed to persist universe:', error);
    }
  }

  /**
   * Get current universe
   */
  async getCurrentUniverse(): Promise<UniverseBuilderResult | null> {
    const snapshot = await prisma.universeSnapshot.findFirst({
      orderBy: { timestamp: 'desc' },
    });

    if (!snapshot) return null;

    const payload = snapshot.payload as any;

    return {
      timestamp: snapshot.timestamp,
      pinnedSymbols: payload.pinned || [],
      hotSymbols: payload.hot || [],
      totalSymbols: snapshot.totalCount,
      stats: {
        moversFound: 0,
        volumeSpikesFound: 0,
        newsTriggersFound: 0,
        volatilityBreakoutsFound: 0,
        averageHotnessScore: snapshot.hotCount > 0
          ? (payload.hot || []).reduce((sum: number, h: any) => sum + h.hotnessScore, 0) / snapshot.hotCount
          : 0,
      },
    };
  }

  /**
   * Get latest hotness scores for a symbol
   */
  async getSymbolHotness(symbol: string): Promise<HotSymbolCandidate | null> {
    const symbolRecord = await prisma.symbol.findUnique({
      where: { symbol },
    });

    if (!symbolRecord) return null;

    const hotness = await prisma.hotnessScore.findFirst({
      where: { symbolId: symbolRecord.id },
      orderBy: { timestamp: 'desc' },
    });

    if (!hotness) return null;

    const features = hotness.features as any;
    const discoveryMeta = hotness.discoveryMeta as any;

    return {
      symbol: symbolRecord.symbol,
      name: symbolRecord.name,
      exchange: symbolRecord.exchange,
      hotnessScore: hotness.hotnessScore,
      technicalScore: hotness.technicalScore,
      eventBoost: hotness.eventBoost,
      discoveryStrategies: discoveryMeta?.sources || [],
      features,
      discoveryMeta: discoveryMeta || { sources: [], timestamps: {}, confidence: 0 },
    };
  }
}

// Singleton instance
export const universeBuilder = new UniverseBuilderService();
