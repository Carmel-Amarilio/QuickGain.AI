import 'dotenv/config';
import { prismaClient as prisma } from '../lib/prisma.js';

export interface OrderRequest {
  symbol: string;
  side: string;
  quantity: number;
  price: number;
  stopLossPct?: number;
  takeProfitPct?: number;
  rationale?: string;
}

export interface ExecutionResult {
  success: boolean;
  orderId?: string;
  fillId?: string;
  positionId?: string;
  error?: string;
}

/**
 * SimulationExecutorService - Temporarily stubbed for compilation
 * TODO: Implement proper execution logic with correct schema fields
 */
export class SimulationExecutorService {
  async executeOrder(request: OrderRequest): Promise<ExecutionResult> {
    console.log(`📝 [STUB] Executing ${request.side} order: ${request.quantity} ${request.symbol} @ $${request.price.toFixed(2)}`);

    // Stub implementation - log event only
    await prisma.eventLog.create({
      data: {
        level: 'INFO',
        category: 'EXECUTION',
        message: `[STUB] ${request.side} ${request.quantity} ${request.symbol} @ $${request.price.toFixed(2)}`,
        metadata: { request } as any,
      },
    });

    return {
      success: false,
      error: 'SimulationExecutorService is currently stubbed - execution not implemented',
    };
  }

  async checkPositionTriggers(_currentPrices: Map<string, number>): Promise<void> {
    // Stub - no-op
    console.log('📝 [STUB] checkPositionTriggers called');
  }

  async getPortfolioSummary() {
    const portfolio = await prisma.portfolioSnapshot.findFirst({
      orderBy: { timestamp: 'desc' },
    });

    const openPositions = await prisma.position.findMany();

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const todayTrades = await prisma.trade.findMany({
      where: {
        exitTime: {
          gte: todayStart,
        },
      },
    });

    return {
      portfolio,
      openPositions,
      todayTrades,
    };
  }
}
