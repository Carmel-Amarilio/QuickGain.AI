import { FinnhubService } from './finnhub.service.js';
import { getUniverseSymbols } from '../data/symbol-universes.js';
import { prismaClient as prisma } from '../lib/prisma.js';
let finnhub: FinnhubService;

// Configuration from environment
const UNIVERSE_SOURCE = process.env.UNIVERSE_SOURCE || 'LIQUID_200';
const UNIVERSE_SIZE = parseInt(process.env.UNIVERSE_SIZE || '200', 10);
const BATCH_SIZE = 50; // Process 50 symbols per batch
const CONCURRENT_BATCHES = 10; // Process 10 batches in parallel

export class MarketDataService {
  constructor() {
    if (!finnhub) {
      finnhub = new FinnhubService();
    }
  }

  /**
   * Initialize stock universe in database from configured source
   */
  async initializeUniverse(): Promise<void> {
    console.log(`📊 Initializing ${UNIVERSE_SOURCE} universe (${UNIVERSE_SIZE} symbols)...`);

    try {
      const symbols = getUniverseSymbols(UNIVERSE_SOURCE, UNIVERSE_SIZE);

      let upsertedCount = 0;

      for (const symbolDef of symbols) {
        await prisma.symbol.upsert({
          where: { symbol: symbolDef.symbol },
          update: {
            name: symbolDef.name,
            exchange: symbolDef.exchange,
            type: symbolDef.sector === 'ETF' ? 'ETF' : 'STOCK',
            currency: 'USD',
            isActive: true,
            marketCap: symbolDef.marketCap,
            avgVolume: symbolDef.avgVolume,
            sector: symbolDef.sector,
            activationSource: UNIVERSE_SOURCE,
          },
          create: {
            symbol: symbolDef.symbol,
            name: symbolDef.name,
            exchange: symbolDef.exchange,
            type: symbolDef.sector === 'ETF' ? 'ETF' : 'STOCK',
            currency: 'USD',
            isActive: true,
            marketCap: symbolDef.marketCap,
            avgVolume: symbolDef.avgVolume,
            sector: symbolDef.sector,
            activationSource: UNIVERSE_SOURCE,
          },
        });
        upsertedCount++;
      }

      console.log(`✅ Initialized ${upsertedCount} symbols from ${UNIVERSE_SOURCE}`);
    } catch (error) {
      console.error('❌ Failed to initialize universe:', (error as Error).message);
      throw error;
    }
  }

  /**
   * Collect current market data for all active symbols with parallel batching
   */
  async collectMarketData(): Promise<number> {
    console.log('📈 Collecting market data...');

    const symbols = await prisma.symbol.findMany({
      where: { isActive: true },
    });

    if (symbols.length === 0) {
      console.log('⚠️  No active symbols found. Initializing universe...');
      await this.initializeUniverse();
      return this.collectMarketData();
    }

    console.log(`  Processing ${symbols.length} symbols in batches of ${BATCH_SIZE}...`);

    // Split symbols into batches
    const batches = this.createBatches(symbols, BATCH_SIZE);
    let successCount = 0;
    const timestamp = new Date();

    // Process batches in parallel (CONCURRENT_BATCHES at a time)
    for (let i = 0; i < batches.length; i += CONCURRENT_BATCHES) {
      const batchGroup = batches.slice(i, i + CONCURRENT_BATCHES);

      const results = await Promise.allSettled(
        batchGroup.map(batch => this.processBatch(batch, timestamp))
      );

      // Count successes
      results.forEach(result => {
        if (result.status === 'fulfilled') {
          successCount += result.value;
        }
      });

      console.log(`  Processed batches ${i + 1}-${Math.min(i + CONCURRENT_BATCHES, batches.length)} of ${batches.length}`);
    }

    console.log(`✅ Collected data for ${successCount}/${symbols.length} symbols`);
    return successCount;
  }

  /**
   * Helper: Create batches from array
   */
  private createBatches<T>(items: T[], batchSize: number): T[][] {
    const batches: T[][] = [];
    for (let i = 0; i < items.length; i += batchSize) {
      batches.push(items.slice(i, i + batchSize));
    }
    return batches;
  }

  /**
   * Helper: Process a single batch of symbols
   */
  private async processBatch(
    symbols: any[],
    timestamp: Date
  ): Promise<number> {
    let successCount = 0;

    for (const symbolRecord of symbols) {
      try {
        const quote = await finnhub.getQuote(symbolRecord.symbol);

        // Store as a 1-minute bar
        await prisma.marketBar.create({
          data: {
            symbolId: symbolRecord.id,
            timeframe: '1m',
            timestamp,
            open: quote.o,
            high: quote.h,
            low: quote.l,
            close: quote.c,
            volume: 0, // Quote doesn't include volume, would need candles
          },
        });

        successCount++;

        // Rate limiting: wait 100ms between requests within batch
        await new Promise(resolve => setTimeout(resolve, 100));
      } catch (error) {
        console.error(`  ✗ Failed to fetch ${symbolRecord.symbol}:`, (error as Error).message);
      }
    }

    return successCount;
  }

  /**
   * Collect news for active symbols (limited to save API calls)
   * Default limit: 30 symbols to stay within NewsAPI rate limits
   */
  async collectNews(limit: number = 30): Promise<number> {
    console.log(`📰 Collecting news for up to ${limit} symbols...`);

    const symbols = await prisma.symbol.findMany({
      where: { isActive: true },
      select: { id: true, symbol: true },
      take: limit, // Limit to save API calls (will be enhanced with caching in Phase 4)
    });

    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);

    const fromDate = yesterday.toISOString().split('T')[0];
    const toDate = today.toISOString().split('T')[0];

    let newsCount = 0;

    // Process news collection in batches (smaller batches for API rate limits)
    const newsBatches = this.createBatches(symbols, 10);

    for (let i = 0; i < newsBatches.length; i++) {
      const batch = newsBatches[i];

      for (const symbolRecord of batch) {
        try {
          const news = await finnhub.getCompanyNews(
            symbolRecord.symbol,
            fromDate,
            toDate
          );

          for (const article of news.slice(0, 5)) { // Keep top 5 news per symbol
            await prisma.newsItem.create({
              data: {
                symbolId: symbolRecord.id,
                title: article.headline,
                source: article.source,
                url: article.url,
                publishedAt: new Date(article.datetime * 1000),
                sentiment: null, // Will be analyzed by AI later
              },
            });
            newsCount++;
          }

          // Rate limiting
          await new Promise(resolve => setTimeout(resolve, 100));
        } catch (error) {
          console.error(`  ✗ Failed to fetch news for ${symbolRecord.symbol}:`, (error as Error).message);
        }
      }

      console.log(`  Processed news batch ${i + 1}/${newsBatches.length}`);
    }

    console.log(`✅ Collected ${newsCount} news articles for ${symbols.length} symbols`);
    return newsCount;
  }

  /**
   * Get historical candles for a symbol
   */
  async collectHistoricalData(
    symbol: string,
    days: number = 30
  ): Promise<void> {
    console.log(`📊 Collecting ${days} days of historical data for ${symbol}...`);

    const symbolRecord = await prisma.symbol.findUnique({
      where: { symbol },
    });

    if (!symbolRecord) {
      throw new Error(`Symbol ${symbol} not found in database`);
    }

    const to = Math.floor(Date.now() / 1000);
    const from = to - (days * 24 * 60 * 60);

    const candles = await finnhub.getCandles(symbol, 'D', from, to);

    if (candles.s !== 'ok') {
      throw new Error(`Failed to fetch candles for ${symbol}: ${candles.s}`);
    }

    let savedCount = 0;

    for (let i = 0; i < candles.t.length; i++) {
      await prisma.marketBar.create({
        data: {
          symbolId: symbolRecord.id,
          timeframe: '1d',
          timestamp: new Date(candles.t[i] * 1000),
          open: candles.o[i],
          high: candles.h[i],
          low: candles.l[i],
          close: candles.c[i],
          volume: candles.v[i],
        },
      });
      savedCount++;
    }

    console.log(`✅ Saved ${savedCount} daily bars for ${symbol}`);
  }
}
