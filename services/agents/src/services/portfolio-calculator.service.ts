import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

export interface PortfolioState {
  totalEquity: number;
  cashBalance: number;
  positionsValue: number;
  totalPnL: number;
  totalReturnPct: number;
  openPositions: number;
}

export class PortfolioCalculatorService {
  /**
   * Calculate current portfolio state from positions and trades
   */
  async getCurrentState(currentPrices?: Map<string, number>): Promise<PortfolioState> {
    const initialCapital = parseFloat(process.env.INITIAL_CAPITAL || '1000');

    // Get all closed trades to calculate total realized P&L
    const allTrades = await prisma.trade.findMany();
    const totalRealizedPnL = allTrades.reduce((sum, trade) => sum + trade.netPnl, 0);

    // Get all open positions
    const openPositions = await prisma.position.findMany({
      where: { status: 'OPEN' },
    });

    // Calculate positions value and unrealized P&L
    let totalPositionsValue = 0;
    let totalUnrealizedPnL = 0;

    for (const position of openPositions) {
      const entryPrice = position.entryPrice;
      const quantity = position.quantity;

      // Use current price if available, otherwise use entry price
      const currentPrice = currentPrices?.get(position.symbolId) ?? entryPrice;

      const positionValue = quantity * currentPrice;
      const unrealizedPnL = (currentPrice - entryPrice) * quantity;

      totalPositionsValue += positionValue;
      totalUnrealizedPnL += unrealizedPnL;
    }

    // Calculate portfolio values
    const cashBalance = initialCapital + totalRealizedPnL - (openPositions.reduce((sum, p) => sum + p.entryPrice * p.quantity, 0));
    const totalEquity = cashBalance + totalPositionsValue;
    const totalPnL = totalRealizedPnL + totalUnrealizedPnL;
    const totalReturnPct = ((totalEquity - initialCapital) / initialCapital) * 100;

    return {
      totalEquity,
      cashBalance,
      positionsValue: totalPositionsValue,
      totalPnL,
      totalReturnPct,
      openPositions: openPositions.length,
    };
  }

  /**
   * Create a portfolio snapshot
   */
  async createSnapshot(state: PortfolioState): Promise<void> {
    // Get yesterday's snapshot for daily P&L calculation
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    yesterday.setHours(0, 0, 0, 0);

    const yesterdaySnapshot = await prisma.portfolioSnapshot.findFirst({
      where: {
        timestamp: {
          gte: yesterday,
        },
      },
      orderBy: { timestamp: 'asc' },
    });

    let dailyPnL = 0;
    let dailyPnLPct = 0;

    if (yesterdaySnapshot) {
      dailyPnL = state.totalEquity - yesterdaySnapshot.equity;
      dailyPnLPct = (dailyPnL / yesterdaySnapshot.equity) * 100;
    }

    await prisma.portfolioSnapshot.create({
      data: {
        timestamp: new Date(),
        equity: state.totalEquity,
        cash: state.cashBalance,
        exposure: state.positionsValue,
        exposurePct: (state.positionsValue / state.totalEquity) * 100,
        openPositions: state.openPositions,
        dailyPnL,
        dailyPnLPct,
      },
    });
  }
}
