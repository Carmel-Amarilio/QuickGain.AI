import 'dotenv/config';
import { rateLimiter } from './rate-limiter.service.js';
import { FinnhubService, NewsItem, Quote } from './finnhub.service.js';
import { prismaClient as prisma } from '../lib/prisma.js';

/**
 * Dynamic Universe Builder v2
 *
 * Builds trading universe from two sources:
 * 1) PinnedSymbols: All currently owned positions (NEVER forget)
 * 2) HotStocks: Discovered dynamically using News-first + Quote-wide
 *
 * News-first: Extract tickers from market news + impact scoring
 * Quote-wide: Scan many symbols with quote-only for price/volume movement
 */

// Configuration
const UNIVERSE_TARGET_SIZE = parseInt(process.env.UNIVERSE_TARGET_SIZE || '200', 10);
const NEWS_REFRESH_MINUTES = parseInt(process.env.NEWS_REFRESH_MINUTES || '30', 10);
const QUOTE_SCAN_BATCH_SIZE = parseInt(process.env.QUOTE_SCAN_BATCH_SIZE || '500', 10);
const MIN_PRICE_USD = parseFloat(process.env.MIN_SYMBOL_PRICE || '3.0');
const MIN_HOTNESS_SCORE = parseInt(process.env.MIN_HOTNESS_SCORE || '30', 10);
const ENABLE_QUOTE_WIDE = process.env.UNIVERSE_ENABLE_QUOTE_WIDE !== 'false'; // Disable to avoid rate limit conflicts

// Impact keywords for news scoring
const HIGH_IMPACT_KEYWORDS = [
  'earnings', 'guidance', 'fda', 'approval', 'acquisition', 'merger',
  'lawsuit', 'upgrade', 'downgrade', 'bankruptcy', 'partnership',
  'breakthrough', 'scandal', 'ceo', 'executive', 'dividend', 'split',
  'buyout', 'patent', 'clinical', 'trial', 'results',
];

export interface NewsHotCandidate {
  symbol: string;
  newsImpactScore: number;  // 0-100
  mentionCount: number;
  latestNewsTime: Date;
  impactKeywords: string[];
  headlines: string[];
}

export interface QuoteHotCandidate {
  symbol: string;
  quoteScore: number;  // 0-100
  priceChangePct: number;
  intradayRangePct: number;
  relativeVolume?: number;
  currentPrice: number;
}

export interface HotStockCandidate {
  symbol: string;
  name: string;
  hotnessScore: number;  // 0-100 composite
  newsImpactScore: number;
  quoteScore: number;
  discoverySource: 'NEWS' | 'QUOTE' | 'BOTH';
  features: {
    priceChangePct?: number;
    intradayRangePct?: number;
    relativeVolume?: number;
    mentionCount?: number;
    impactKeywords?: string[];
  };
  timestamp: Date;
}

export interface UniverseSnapshot {
  timestamp: Date;
  pinnedSymbols: string[];
  hotStocks: HotStockCandidate[];
  totalUniverse: string[];
  metrics: {
    pinnedCount: number;
    hotCount: number;
    newsHotCount: number;
    quoteHotCount: number;
    totalCount: number;
    newsApiCalls: number;
    quoteApiCalls: number;
  };
}

export class UniverseBuilderV2Service {
  private finnhubService: FinnhubService;
  private lastNewsUpdate: Date | null = null;
  private newsCache: Map<string, NewsHotCandidate> = new Map();

  constructor() {
    this.finnhubService = new FinnhubService();
  }

  /**
   * Build complete universe: Pinned + HotStocks
   */
  async buildUniverse(): Promise<UniverseSnapshot> {
    console.log('🌍 Universe Builder V2: Starting dynamic discovery...');
    const startTime = Date.now();
    let newsApiCalls = 0;
    let quoteApiCalls = 0;

    // STEP 1: Get pinned symbols (owned positions)
    const pinnedSymbols = await this.getPinnedSymbols();
    console.log(`📌 Pinned symbols: ${pinnedSymbols.length} (owned positions)`);

    // STEP 2: News-first discovery
    const shouldRefreshNews = !this.lastNewsUpdate ||
      (Date.now() - this.lastNewsUpdate.getTime()) > NEWS_REFRESH_MINUTES * 60 * 1000;

    let newsHotCandidates: NewsHotCandidate[] = [];
    if (shouldRefreshNews) {
      console.log('📰 Running News-first discovery...');
      newsHotCandidates = await this.discoverFromNews();
      newsApiCalls = 1; // Market news API call
      this.lastNewsUpdate = new Date();
      console.log(`   Found ${newsHotCandidates.length} news-hot candidates`);
    } else {
      const cacheAge = Math.floor((Date.now() - this.lastNewsUpdate.getTime()) / 1000 / 60);
      console.log(`📰 Using cached news (${cacheAge} min old)`);
      newsHotCandidates = Array.from(this.newsCache.values());
    }

    // STEP 3: Quote-wide discovery (optional - disabled to avoid rate limit conflicts)
    let quoteHotCandidates: QuoteHotCandidate[] = [];
    if (ENABLE_QUOTE_WIDE) {
      console.log('📊 Running Quote-wide discovery...');
      quoteHotCandidates = await this.discoverFromQuotes();
      quoteApiCalls = quoteHotCandidates.length;
      console.log(`   Found ${quoteHotCandidates.length} quote-hot candidates`);
    } else {
      console.log('⏭️  Quote-wide discovery disabled (Market Scanner handles this)');
    }

    // STEP 4: Merge into HotStocks
    console.log('🔥 Merging News + Quote into HotStocks...');
    const hotStocks = await this.mergeIntoHotStocks(newsHotCandidates, quoteHotCandidates);
    console.log(`   Total HotStocks: ${hotStocks.length} (min hotness: ${MIN_HOTNESS_SCORE})`);

    // STEP 5: Build final universe
    const totalUniverse = this.buildFinalUniverse(pinnedSymbols, hotStocks);

    // STEP 6: Persist snapshot
    const snapshot: UniverseSnapshot = {
      timestamp: new Date(),
      pinnedSymbols,
      hotStocks,
      totalUniverse,
      metrics: {
        pinnedCount: pinnedSymbols.length,
        hotCount: hotStocks.length,
        newsHotCount: newsHotCandidates.length,
        quoteHotCount: quoteHotCandidates.length,
        totalCount: totalUniverse.length,
        newsApiCalls,
        quoteApiCalls,
      },
    };

    await this.persistSnapshot(snapshot);

    const duration = Date.now() - startTime;
    console.log(`✅ Universe built in ${duration}ms`);
    console.log(`   Breakdown: ${pinnedSymbols.length} pinned + ${hotStocks.length} hot = ${totalUniverse.length} total`);
    console.log(`   API calls: ${newsApiCalls} news + ${quoteApiCalls} quotes = ${newsApiCalls + quoteApiCalls} total`);

    // Log top 10 hot stocks
    if (hotStocks.length > 0) {
      console.log('   Top 10 hottest:');
      hotStocks.slice(0, 10).forEach((h, i) => {
        console.log(`     ${i + 1}. ${h.symbol} (${h.hotnessScore.toFixed(0)}) - ${h.discoverySource}`);
      });
    }

    return snapshot;
  }

  /**
   * STEP 1: Get pinned symbols (owned positions)
   */
  private async getPinnedSymbols(): Promise<string[]> {
    try {
      // Get all positions (all positions in DB are considered open)
      const openPositions = await prisma.position.findMany({
        include: { symbol: true },
      });

      // Get manually pinned symbols
      const pinnedRecords = await prisma.pinnedSymbol.findMany({
        where: {
          expiresAt: {
            gte: new Date(), // Not expired
          },
        },
        include: { symbol: true },
      });

      const symbols = new Set<string>();

      // Add open positions
      openPositions.forEach(p => symbols.add(p.symbol.symbol));

      // Add pinned
      pinnedRecords.forEach(p => symbols.add(p.symbol.symbol));

      return Array.from(symbols);
    } catch (error) {
      console.error('❌ [UniverseBuilder] Error fetching pinned symbols:', error);
      console.error('   Error details:', JSON.stringify(error, null, 2));
      console.error('   Falling back to empty pinned list (safe fallback)');
      return []; // Safe fallback - never break the pipeline
    }
  }

  /**
   * STEP 2: News-first discovery
   * Extract tickers from market news and score by impact
   */
  private async discoverFromNews(): Promise<NewsHotCandidate[]> {
    try {
      // Wait for rate limit
      await rateLimiter.waitForTokens('finnhub', 1);

      // Fetch market news (general category)
      const news = await this.finnhubService.getMarketNews('general');

      console.log(`   Retrieved ${news.length} market news items`);

      // Group news by symbol/ticker mentioned
      const symbolMentions = new Map<string, {
        count: number;
        headlines: string[];
        keywords: Set<string>;
        latestTime: number;
      }>();

      for (const item of news) {
        // Extract symbols from headline and summary
        const tickers = this.extractTickers(item.headline + ' ' + item.summary);

        // Check for impact keywords
        const keywords = this.findImpactKeywords(item.headline + ' ' + item.summary);

        for (const ticker of tickers) {
          if (!symbolMentions.has(ticker)) {
            symbolMentions.set(ticker, {
              count: 0,
              headlines: [],
              keywords: new Set(),
              latestTime: 0,
            });
          }

          const entry = symbolMentions.get(ticker)!;
          entry.count++;
          entry.headlines.push(item.headline);
          keywords.forEach(kw => entry.keywords.add(kw));
          entry.latestTime = Math.max(entry.latestTime, item.datetime);
        }
      }

      // Score each ticker
      const candidates: NewsHotCandidate[] = [];
      const now = Date.now() / 1000; // Unix timestamp in seconds

      for (const [symbol, data] of symbolMentions.entries()) {
        // Recency score (0-40): newer = higher
        const ageHours = (now - data.latestTime) / 3600;
        let recencyScore = 0;
        if (ageHours < 1) recencyScore = 40;
        else if (ageHours < 3) recencyScore = 30;
        else if (ageHours < 6) recencyScore = 20;
        else if (ageHours < 12) recencyScore = 10;
        else if (ageHours < 24) recencyScore = 5;

        // Mention count score (0-30): more mentions = higher
        const mentionScore = Math.min(30, data.count * 10);

        // Keyword impact score (0-30): high-impact keywords = higher
        const keywordScore = Math.min(30, data.keywords.size * 10);

        const newsImpactScore = Math.min(100, recencyScore + mentionScore + keywordScore);

        // Only include if score is decent
        if (newsImpactScore >= 20) {
          candidates.push({
            symbol,
            newsImpactScore,
            mentionCount: data.count,
            latestNewsTime: new Date(data.latestTime * 1000),
            impactKeywords: Array.from(data.keywords),
            headlines: data.headlines.slice(0, 3), // Top 3 headlines
          });
        }
      }

      // Update cache
      this.newsCache.clear();
      candidates.forEach(c => this.newsCache.set(c.symbol, c));

      // Sort by score
      return candidates.sort((a, b) => b.newsImpactScore - a.newsImpactScore);

    } catch (error) {
      console.error('Error in news discovery:', error);
      return [];
    }
  }

  /**
   * STEP 3: Quote-wide discovery
   * Scan many symbols with quote-only for price/volume movement
   */
  private async discoverFromQuotes(): Promise<QuoteHotCandidate[]> {
    try {
      // Get all active symbols from database
      const allSymbols = await prisma.symbol.findMany({
        where: { isActive: true },
        select: { symbol: true, name: true },
        take: QUOTE_SCAN_BATCH_SIZE,
      });

      console.log(`   Scanning ${allSymbols.length} symbols with quote-only...`);

      const candidates: QuoteHotCandidate[] = [];

      for (const { symbol } of allSymbols) {
        try {
          // Wait for rate limit
          await rateLimiter.waitForTokens('finnhub', 1);

          // Fetch quote
          const quote = await this.finnhubService.getQuote(symbol);

          // Safety filter: price > $3
          if (quote.c < MIN_PRICE_USD) continue;

          // Calculate metrics
          const priceChangePct = quote.dp;
          const intradayRangePct = ((quote.h - quote.l) / quote.pc) * 100;

          // Volume spike (from cached data if available)
          const relativeVolume = await this.calculateRelativeVolume(symbol);

          // Compute quote score
          const priceScore = Math.min(45, Math.abs(priceChangePct) * 9); // ±5% = 45pts
          const rangeScore = Math.min(35, intradayRangePct * 7); // 5% range = 35pts
          const volumeScore = relativeVolume ? Math.min(20, (relativeVolume - 1) * 20) : 0; // 2x vol = 20pts

          const quoteScore = Math.min(100, priceScore + rangeScore + volumeScore);

          // Only include if score is decent
          if (quoteScore >= 25) {
            candidates.push({
              symbol,
              quoteScore,
              priceChangePct,
              intradayRangePct,
              relativeVolume,
              currentPrice: quote.c,
            });
          }

        } catch (error: any) {
          // Silent fail for individual symbols
          if (!error.message.includes('429')) {
            console.error(`  Failed ${symbol}:`, error.message);
          }
        }
      }

      // Sort by score
      return candidates.sort((a, b) => b.quoteScore - a.quoteScore);

    } catch (error) {
      console.error('Error in quote discovery:', error);
      return [];
    }
  }

  /**
   * STEP 4: Merge News + Quote into HotStocks
   */
  private async mergeIntoHotStocks(
    newsCandidates: NewsHotCandidate[],
    quoteCandidates: QuoteHotCandidate[]
  ): Promise<HotStockCandidate[]> {
    const merged = new Map<string, HotStockCandidate>();

    // Add news candidates
    for (const news of newsCandidates) {
      const symbolRecord = await prisma.symbol.findUnique({
        where: { symbol: news.symbol },
      });

      if (!symbolRecord) continue;

      merged.set(news.symbol, {
        symbol: news.symbol,
        name: symbolRecord.name,
        hotnessScore: news.newsImpactScore * 0.45, // 45% weight from news
        newsImpactScore: news.newsImpactScore,
        quoteScore: 0,
        discoverySource: 'NEWS',
        features: {
          mentionCount: news.mentionCount,
          impactKeywords: news.impactKeywords,
        },
        timestamp: new Date(),
      });
    }

    // Add quote candidates
    for (const quote of quoteCandidates) {
      const symbolRecord = await prisma.symbol.findUnique({
        where: { symbol: quote.symbol },
      });

      if (!symbolRecord) continue;

      if (merged.has(quote.symbol)) {
        // Already in from news - merge scores
        const existing = merged.get(quote.symbol)!;
        existing.quoteScore = quote.quoteScore;
        existing.hotnessScore += quote.quoteScore * 0.55; // Add 55% weight from quote
        existing.discoverySource = 'BOTH';
        existing.features = {
          ...existing.features,
          priceChangePct: quote.priceChangePct,
          intradayRangePct: quote.intradayRangePct,
          relativeVolume: quote.relativeVolume,
        };
      } else {
        // Quote-only candidate
        merged.set(quote.symbol, {
          symbol: quote.symbol,
          name: symbolRecord.name,
          hotnessScore: quote.quoteScore * 0.55, // 55% weight from quote only
          newsImpactScore: 0,
          quoteScore: quote.quoteScore,
          discoverySource: 'QUOTE',
          features: {
            priceChangePct: quote.priceChangePct,
            intradayRangePct: quote.intradayRangePct,
            relativeVolume: quote.relativeVolume,
          },
          timestamp: new Date(),
        });
      }
    }

    // Filter by minimum hotness and sort
    return Array.from(merged.values())
      .filter(h => h.hotnessScore >= MIN_HOTNESS_SCORE)
      .sort((a, b) => b.hotnessScore - a.hotnessScore)
      .slice(0, UNIVERSE_TARGET_SIZE);
  }

  /**
   * STEP 5: Build final universe with priority
   */
  private buildFinalUniverse(pinnedSymbols: string[], hotStocks: HotStockCandidate[]): string[] {
    const universe = new Set<string>();

    // Priority 1: Pinned symbols (always included)
    pinnedSymbols.forEach(s => universe.add(s));

    // Priority 2: Hot stocks
    hotStocks.forEach(h => universe.add(h.symbol));

    return Array.from(universe);
  }

  /**
   * Extract ticker symbols from text
   */
  private extractTickers(text: string): string[] {
    const tickers: string[] = [];

    // Pattern: 1-5 uppercase letters (common ticker format)
    const tickerPattern = /\b[A-Z]{1,5}\b/g;
    const matches = text.match(tickerPattern) || [];

    // Filter out common words that aren't tickers
    const blacklist = new Set(['THE', 'AND', 'FOR', 'WITH', 'FROM', 'THIS', 'THAT', 'WILL', 'HAVE', 'NYSE', 'NASDAQ', 'ETF', 'CEO', 'CFO', 'USA', 'USD', 'EUR', 'GBP']);

    for (const match of matches) {
      if (!blacklist.has(match) && match.length >= 2) {
        tickers.push(match);
      }
    }

    return [...new Set(tickers)]; // Deduplicate
  }

  /**
   * Find impact keywords in text
   */
  private findImpactKeywords(text: string): string[] {
    const lowerText = text.toLowerCase();
    const found: string[] = [];

    for (const keyword of HIGH_IMPACT_KEYWORDS) {
      if (lowerText.includes(keyword)) {
        found.push(keyword);
      }
    }

    return found;
  }

  /**
   * Calculate relative volume from cached data
   */
  private async calculateRelativeVolume(symbol: string): Promise<number | undefined> {
    try {
      const symbolRecord = await prisma.symbol.findUnique({
        where: { symbol },
      });

      if (!symbolRecord) return undefined;

      // Get recent volume data from cache
      const recentBars = await prisma.marketBar.findMany({
        where: {
          symbolId: symbolRecord.id,
          timeframe: '5m',
        },
        orderBy: { timestamp: 'desc' },
        take: 20,
      });

      if (recentBars.length < 10) return undefined;

      const currentVolume = recentBars[0].volume;
      const avgVolume = recentBars.slice(1, 11).reduce((sum, b) => sum + b.volume, 0) / 10;

      return avgVolume > 0 ? currentVolume / avgVolume : undefined;

    } catch (error) {
      return undefined;
    }
  }

  /**
   * Persist universe snapshot to database
   */
  private async persistSnapshot(snapshot: UniverseSnapshot): Promise<void> {
    try {
      await prisma.universeSnapshot.create({
        data: {
          pinnedCount: snapshot.metrics.pinnedCount,
          hotCount: snapshot.metrics.hotCount,
          totalCount: snapshot.metrics.totalCount,
          payload: {
            pinned: snapshot.pinnedSymbols,
            hot: snapshot.hotStocks.map(h => ({
              symbol: h.symbol,
              hotnessScore: h.hotnessScore,
              source: h.discoverySource,
              newsScore: h.newsImpactScore,
              quoteScore: h.quoteScore,
            })),
            metrics: snapshot.metrics,
          },
        },
      });

      // Store individual hotness scores
      for (const hot of snapshot.hotStocks) {
        const symbolRecord = await prisma.symbol.findUnique({
          where: { symbol: hot.symbol },
        });

        if (!symbolRecord) continue;

        await prisma.hotnessScore.create({
          data: {
            symbolId: symbolRecord.id,
            technicalScore: hot.quoteScore,
            eventBoost: hot.newsImpactScore,
            hotnessScore: hot.hotnessScore,
            features: hot.features,
            discoveryMeta: {
              source: hot.discoverySource,
              timestamp: hot.timestamp.toISOString(),
            },
          },
        });
      }

      console.log('💾 Universe snapshot persisted');

    } catch (error) {
      console.error('Failed to persist universe:', error);
    }
  }

  /**
   * Get current universe from latest snapshot
   */
  async getCurrentUniverse(): Promise<UniverseSnapshot | null> {
    const snapshot = await prisma.universeSnapshot.findFirst({
      orderBy: { timestamp: 'desc' },
    });

    if (!snapshot) return null;

    const payload = snapshot.payload as any;

    return {
      timestamp: snapshot.timestamp,
      pinnedSymbols: payload.pinned || [],
      hotStocks: payload.hot || [],
      totalUniverse: [...(payload.pinned || []), ...(payload.hot || []).map((h: any) => h.symbol)],
      metrics: payload.metrics || {
        pinnedCount: snapshot.pinnedCount,
        hotCount: snapshot.hotCount,
        newsHotCount: 0,
        quoteHotCount: 0,
        totalCount: snapshot.totalCount,
        newsApiCalls: 0,
        quoteApiCalls: 0,
      },
    };
  }
}

// Singleton instance
export const universeBuilderV2 = new UniverseBuilderV2Service();
