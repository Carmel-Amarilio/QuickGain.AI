import { z } from 'zod';

export enum Timeframe {
  ONE_MINUTE = '1m',
  FIVE_MINUTES = '5m',
  FIFTEEN_MINUTES = '15m',
  THIRTY_MINUTES = '30m',
  ONE_HOUR = '1h',
  FOUR_HOURS = '4h',
  ONE_DAY = '1d',
}

export interface OHLCV {
  timestamp: Date;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface MarketBar extends OHLCV {
  symbol: string;
  timeframe: Timeframe;
}

export interface Quote {
  symbol: string;
  bid: number;
  ask: number;
  last: number;
  volume: number;
  timestamp: Date;
}

export const NewsItemSchema = z.object({
  symbol: z.string(),
  title: z.string(),
  source: z.string(),
  url: z.string().url(),
  publishedAt: z.coerce.date(),
  sentiment: z.enum(['POSITIVE', 'NEGATIVE', 'NEUTRAL']).optional(),
});

export type NewsItem = z.infer<typeof NewsItemSchema>;

export interface Symbol {
  symbol: string;
  name: string;
  exchange: string;
  type: 'STOCK' | 'ETF' | 'CRYPTO';
  currency: string;
  isActive: boolean;
}
