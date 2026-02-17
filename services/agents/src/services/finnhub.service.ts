import 'dotenv/config';
import { z } from 'zod';
import { ApiTrackerService } from './api-tracker.service.js';
import { quoteCacheService } from './quote-cache.service.js';

const FINNHUB_BASE_URL = 'https://finnhub.io/api/v1';
const API_KEY = process.env.FINNHUB_API_KEY;

// Response schemas
const QuoteSchema = z.object({
  c: z.number(), // Current price
  d: z.number().nullable().transform(val => val ?? 0), // Change (null when market closed)
  dp: z.number().nullable().transform(val => val ?? 0), // Percent change (null when market closed)
  h: z.number(), // High
  l: z.number(), // Low
  o: z.number(), // Open
  pc: z.number(), // Previous close
  t: z.number(), // Timestamp
});

const CandleSchema = z.object({
  c: z.array(z.number()), // Close prices
  h: z.array(z.number()), // High prices
  l: z.array(z.number()), // Low prices
  o: z.array(z.number()), // Open prices
  v: z.array(z.number()), // Volume
  t: z.array(z.number()), // Timestamps
  s: z.string(), // Status
});

const NewsSchema = z.object({
  category: z.string(),
  datetime: z.number(),
  headline: z.string(),
  id: z.number(),
  image: z.string().optional(),
  related: z.string().optional(),
  source: z.string(),
  summary: z.string(),
  url: z.string(),
});

export type Quote = z.infer<typeof QuoteSchema>;
export type Candle = z.infer<typeof CandleSchema>;
export type NewsItem = z.infer<typeof NewsSchema>;

export class FinnhubService {
  private apiKey: string;

  constructor() {
    if (!API_KEY) {
      throw new Error('FINNHUB_API_KEY is not set in environment variables');
    }
    this.apiKey = API_KEY;
  }

  private async fetchApi<T>(endpoint: string, params: Record<string, string> = {}): Promise<T> {
    const url = new URL(`${FINNHUB_BASE_URL}${endpoint}`);
    url.searchParams.append('token', this.apiKey);

    Object.entries(params).forEach(([key, value]) => {
      url.searchParams.append(key, value);
    });

    const response = await fetch(url.toString());

    if (!response.ok) {
      throw new Error(`Finnhub API error: ${response.status} ${response.statusText}`);
    }

    return response.json() as Promise<T>;
  }

  /**
   * Get real-time quote for a symbol
   * Checks cache first to avoid duplicate API calls (critical for free tier)
   */
  async getQuote(symbol: string, skipCache = false): Promise<Quote> {
    // Step 1: Check cache first (unless explicitly skipped)
    if (!skipCache) {
      const cached = await quoteCacheService.get(symbol);
      if (cached) {
        // Cache hit - no API call needed!
        return cached;
      }
    }

    // Step 2: Cache miss - fetch from API
    try {
      const data = await this.fetchApi<Quote>('/quote', { symbol });
      const quote = QuoteSchema.parse(data);

      // Track API call
      await ApiTrackerService.logApiCall({
        apiName: 'Finnhub',
        endpoint: '/quote',
        method: 'GET',
        status: 'success',
        requestSummary: `Get ${symbol} price`,
        responseSummary: `$${quote.c.toFixed(2)} (${quote.dp >= 0 ? '+' : ''}${quote.dp.toFixed(2)}%)`,
        decision: `Data collected for ${symbol}`,
      });

      // Step 3: Write to cache for future reuse
      await quoteCacheService.set(symbol, quote);

      return quote;
    } catch (error) {
      // Track failed API call
      await ApiTrackerService.logApiCall({
        apiName: 'Finnhub',
        endpoint: '/quote',
        method: 'GET',
        status: 'error',
        requestSummary: `Get ${symbol} price`,
        responseSummary: 'Request failed',
        errorMessage: error instanceof Error ? error.message : 'Unknown error',
      });

      throw error;
    }
  }

  /**
   * Get candles (OHLCV) for a symbol
   * @param symbol Stock symbol
   * @param resolution Supported resolutions: 1, 5, 15, 30, 60, D, W, M
   * @param from Unix timestamp (from date)
   * @param to Unix timestamp (to date)
   */
  async getCandles(
    symbol: string,
    resolution: '1' | '5' | '15' | '30' | '60' | 'D' | 'W' | 'M',
    from: number,
    to: number
  ): Promise<Candle> {
    const data = await this.fetchApi<Candle>('/stock/candle', {
      symbol,
      resolution,
      from: from.toString(),
      to: to.toString(),
    });
    return CandleSchema.parse(data);
  }

  /**
   * Get company news for a symbol
   * @param symbol Stock symbol
   * @param from Date string (YYYY-MM-DD)
   * @param to Date string (YYYY-MM-DD)
   */
  async getCompanyNews(symbol: string, from: string, to: string): Promise<NewsItem[]> {
    const data = await this.fetchApi<NewsItem[]>('/company-news', {
      symbol,
      from,
      to,
    });
    return z.array(NewsSchema).parse(data);
  }

  /**
   * Get general market news
   * @param category news, forex, crypto, merger (default: general)
   */
  async getMarketNews(category: string = 'general'): Promise<NewsItem[]> {
    const data = await this.fetchApi<NewsItem[]>('/news', { category });
    return z.array(NewsSchema).parse(data);
  }

  /**
   * Batch get quotes for multiple symbols
   */
  async getBatchQuotes(symbols: string[]): Promise<Map<string, Quote>> {
    const quotes = new Map<string, Quote>();

    // Fetch quotes in parallel with rate limiting
    const results = await Promise.allSettled(
      symbols.map(symbol => this.getQuote(symbol))
    );

    results.forEach((result, index) => {
      if (result.status === 'fulfilled') {
        quotes.set(symbols[index], result.value);
      } else {
        console.error(`Failed to fetch quote for ${symbols[index]}:`, result.reason);
      }
    });

    return quotes;
  }
}
