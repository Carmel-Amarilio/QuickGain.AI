import { z } from 'zod';

export enum SignalType {
  BUY = 'BUY',
  SELL = 'SELL',
  HOLD = 'HOLD',
}

export interface TechnicalIndicators {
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
  vwapDistance?: number; // percentage
  bollinger?: {
    upper: number;
    middle: number;
    lower: number;
    bandwidth: number;
  };
  volumeSpike?: number; // ratio to average
  gapPct?: number;
}

export interface CandidateSignal {
  id: string;
  symbol: string;
  timestamp: Date;
  signalType: SignalType;
  score: number; // 0-100
  technicalIndicators: TechnicalIndicators;
  features: Record<string, any>;
  metadata?: Record<string, any>;
}

export const AIDecisionSchema = z.object({
  action: z.enum(['BUY', 'SELL', 'HOLD']),
  confidence: z.number().min(0).max(1),
  rationale: z.string(),
  stop_loss_pct: z.number().min(0).max(100),
  take_profit_pct: z.number().min(0).max(100),
});

export type AIDecision = z.infer<typeof AIDecisionSchema>;

export interface AIDecisionRecord extends AIDecision {
  id: string;
  symbol: string;
  timestamp: Date;
  candidateSignalId: string;
  metadata?: Record<string, any>;
}

export interface AgentContext {
  symbol: string;
  technicalSummary: TechnicalIndicators;
  recentHeadlines: Array<{
    title: string;
    sentiment?: string;
  }>;
  recentPerformance: {
    pct1d?: number;
    pct5d?: number;
    pct20d?: number;
  };
  portfolioExposure: {
    currentExposurePct: number;
    openPositions: number;
    maxPositions: number;
    availableCapital: number;
  };
  riskLimits: {
    maxPositionSizePct: number;
    maxTotalExposurePct: number;
    maxDailyLossPct: number;
    defaultStopLossPct: number;
    defaultTakeProfitPct: number;
  };
}
