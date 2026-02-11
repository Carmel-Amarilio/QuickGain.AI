export interface Portfolio {
  cash: number;
  equity: number;
  buyingPower: number;
  totalValue: number;
  totalExposure: number;
  exposurePct: number;
  openPositions: number;
  currency: string;
  updatedAt: Date;
}

export interface PortfolioSnapshot {
  id: string;
  timestamp: Date;
  equity: number;
  cash: number;
  exposure: number;
  exposurePct: number;
  openPositions: number;
  dailyPnL?: number;
  dailyPnLPct?: number;
}

export interface PerformanceMetrics {
  id: string;
  date: Date;
  startingEquity: number;
  endingEquity: number;
  dailyReturn: number;
  dailyReturnPct: number;
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRate: number;
  avgWin: number;
  avgLoss: number;
  profitFactor: number;
  maxDrawdown: number;
  maxDrawdownPct: number;
  sharpeRatio?: number;
}

export interface EquityCurve {
  timestamp: Date;
  equity: number;
  cash: number;
  drawdown: number;
  drawdownPct: number;
}
