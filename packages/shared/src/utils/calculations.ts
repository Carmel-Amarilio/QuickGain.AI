export function calculatePnL(
  entryPrice: number,
  exitPrice: number,
  quantity: number,
  side: 'BUY' | 'SELL'
): number {
  if (side === 'BUY') {
    return (exitPrice - entryPrice) * quantity;
  } else {
    return (entryPrice - exitPrice) * quantity;
  }
}

export function calculatePnLPct(entryPrice: number, exitPrice: number, side: 'BUY' | 'SELL'): number {
  if (side === 'BUY') {
    return ((exitPrice - entryPrice) / entryPrice) * 100;
  } else {
    return ((entryPrice - exitPrice) / entryPrice) * 100;
  }
}

export function calculatePositionSize(
  equity: number,
  price: number,
  maxPositionSizePct: number
): number {
  const maxPositionValue = equity * (maxPositionSizePct / 100);
  return Math.floor(maxPositionValue / price);
}

export function calculateStopLossPrice(
  entryPrice: number,
  stopLossPct: number,
  side: 'BUY' | 'SELL'
): number {
  if (side === 'BUY') {
    return entryPrice * (1 - stopLossPct / 100);
  } else {
    return entryPrice * (1 + stopLossPct / 100);
  }
}

export function calculateTakeProfitPrice(
  entryPrice: number,
  takeProfitPct: number,
  side: 'BUY' | 'SELL'
): number {
  if (side === 'BUY') {
    return entryPrice * (1 + takeProfitPct / 100);
  } else {
    return entryPrice * (1 - takeProfitPct / 100);
  }
}

export function calculateDrawdown(peak: number, current: number): number {
  return peak - current;
}

export function calculateDrawdownPct(peak: number, current: number): number {
  if (peak === 0) return 0;
  return ((peak - current) / peak) * 100;
}

export function calculateWinRate(wins: number, losses: number): number {
  const total = wins + losses;
  if (total === 0) return 0;
  return (wins / total) * 100;
}

export function calculateProfitFactor(totalWins: number, totalLosses: number): number {
  if (totalLosses === 0) return totalWins > 0 ? Infinity : 0;
  return totalWins / Math.abs(totalLosses);
}

export function calculateSharpeRatio(
  returns: number[],
  riskFreeRate: number = 0
): number {
  if (returns.length === 0) return 0;

  const avgReturn = returns.reduce((sum, r) => sum + r, 0) / returns.length;
  const variance = returns.reduce((sum, r) => sum + Math.pow(r - avgReturn, 2), 0) / returns.length;
  const stdDev = Math.sqrt(variance);

  if (stdDev === 0) return 0;

  return (avgReturn - riskFreeRate) / stdDev;
}
