import { PrismaClient } from '@prisma/client';
import { FinnhubService } from './finnhub.service.js';

const prisma = new PrismaClient();
let finnhub: FinnhubService;

// Initial stock universe - Top 10 mega-cap tech stocks
export const STOCK_UNIVERSE = [
  { symbol: 'AAPL', name: 'Apple Inc.', exchange: 'NASDAQ' },
  { symbol: 'MSFT', name: 'Microsoft Corporation', exchange: 'NASDAQ' },
  { symbol: 'GOOGL', name: 'Alphabet Inc.', exchange: 'NASDAQ' },
  { symbol: 'AMZN', name: 'Amazon.com Inc.', exchange: 'NASDAQ' },
  { symbol: 'NVDA', name: 'NVIDIA Corporation', exchange: 'NASDAQ' },
  { symbol: 'META', name: 'Meta Platforms Inc.', exchange: 'NASDAQ' },
  { symbol: 'TSLA', name: 'Tesla Inc.', exchange: 'NASDAQ' },
  { symbol: 'AMD', name: 'Advanced Micro Devices Inc.', exchange: 'NASDAQ' },
  { symbol: 'NFLX', name: 'Netflix Inc.', exchange: 'NASDAQ' },
  { symbol: 'SPY', name: 'SPDR S&P 500 ETF Trust', exchange: 'NYSE' },
];

export class MarketDataService {
  constructor() {
    if (!finnhub) {
      finnhub = new FinnhubService();
    }
  }

  /**
   * Initialize stock universe in database
   */
  async initializeUniverse(): Promise<void> {
    console.log('📊 Initializing stock universe...');

    for (const stock of STOCK_UNIVERSE) {
      await prisma.symbol.upsert({
        where: { symbol: stock.symbol },
        update: {
          name: stock.name,
          exchange: stock.exchange,
          type: 'STOCK',
          currency: 'USD',
          isActive: true,
        },
        create: {
          symbol: stock.symbol,
          name: stock.name,
          exchange: stock.exchange,
          type: 'STOCK',
          currency: 'USD',
          isActive: true,
        },
      });
    }

    console.log(`✅ Initialized ${STOCK_UNIVERSE.length} symbols`);
  }

  /**
   * Collect current market data for all active symbols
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

    let successCount = 0;
    const timestamp = new Date();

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
        console.log(`  ✓ ${symbolRecord.symbol}: $${quote.c.toFixed(2)} (${quote.dp > 0 ? '+' : ''}${quote.dp.toFixed(2)}%)`);

        // Rate limiting: wait 100ms between requests (600 req/min max)
        await new Promise(resolve => setTimeout(resolve, 100));
      } catch (error) {
        console.error(`  ✗ Failed to fetch ${symbolRecord.symbol}:`, error.message);
      }
    }

    console.log(`✅ Collected data for ${successCount}/${symbols.length} symbols`);
    return successCount;
  }

  /**
   * Collect news for active symbols (limited to save API calls)
   */
  async collectNews(limit?: number): Promise<number> {
    console.log('📰 Collecting news...');

    const symbols = await prisma.symbol.findMany({
      where: { isActive: true },
      select: { id: true, symbol: true },
      take: limit, // Limit number of symbols to fetch news for
    });

    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);

    const fromDate = yesterday.toISOString().split('T')[0];
    const toDate = today.toISOString().split('T')[0];

    let newsCount = 0;

    for (const symbolRecord of symbols) {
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

        console.log(`  ✓ ${symbolRecord.symbol}: ${news.length} articles`);

        // Rate limiting
        await new Promise(resolve => setTimeout(resolve, 100));
      } catch (error) {
        console.error(`  ✗ Failed to fetch news for ${symbolRecord.symbol}:`, error.message);
      }
    }

    console.log(`✅ Collected ${newsCount} news articles`);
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
