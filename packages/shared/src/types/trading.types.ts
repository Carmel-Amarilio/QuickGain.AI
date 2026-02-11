import { z } from 'zod';

export enum OrderType {
  MARKET = 'MARKET',
  LIMIT = 'LIMIT',
  STOP = 'STOP',
  STOP_LIMIT = 'STOP_LIMIT',
}

export enum OrderSide {
  BUY = 'BUY',
  SELL = 'SELL',
}

export enum OrderStatus {
  PENDING = 'PENDING',
  SUBMITTED = 'SUBMITTED',
  PARTIALLY_FILLED = 'PARTIALLY_FILLED',
  FILLED = 'FILLED',
  CANCELLED = 'CANCELLED',
  REJECTED = 'REJECTED',
  EXPIRED = 'EXPIRED',
}

export enum TradingMode {
  SIMULATION = 'SIMULATION',
  LIVE = 'LIVE',
}

export const OrderSchema = z.object({
  symbol: z.string(),
  side: z.nativeEnum(OrderSide),
  type: z.nativeEnum(OrderType),
  quantity: z.number().positive(),
  limitPrice: z.number().positive().optional(),
  stopPrice: z.number().positive().optional(),
  timeInForce: z.enum(['DAY', 'GTC', 'IOC', 'FOK']).default('DAY'),
});

export type Order = z.infer<typeof OrderSchema>;

export interface Position {
  id: string;
  symbol: string;
  quantity: number;
  avgEntryPrice: number;
  currentPrice: number;
  marketValue: number;
  unrealizedPnL: number;
  unrealizedPnLPct: number;
  costBasis: number;
  side: 'LONG' | 'SHORT';
  stopLoss?: number;
  takeProfit?: number;
  openedAt: Date;
  updatedAt: Date;
}

export interface Trade {
  id: string;
  symbol: string;
  side: OrderSide;
  quantity: number;
  entryPrice: number;
  exitPrice: number;
  entryTime: Date;
  exitTime: Date;
  pnl: number;
  pnlPct: number;
  commission: number;
  netPnl: number;
  holdingPeriod: number; // in minutes
  exitReason: 'TAKE_PROFIT' | 'STOP_LOSS' | 'MANUAL' | 'TIME_EXIT' | 'AI_DECISION';
}
