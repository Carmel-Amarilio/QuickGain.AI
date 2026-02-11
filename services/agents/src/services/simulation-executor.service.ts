import 'dotenv/config';
import { PrismaClient, OrderSide, OrderStatus, PositionStatus } from '@prisma/client';
import { Decimal } from '@prisma/client/runtime/library';

const prisma = new PrismaClient();

export interface OrderRequest {
  symbol: string;
  side: OrderSide;
  quantity: number;
  price: number;
  stopLossPct?: number;
  takeProfitPct?: number;
  rationale?: string;
}

export interface ExecutionResult {
  success: boolean;
  orderId?: number;
  fillId?: number;
  positionId?: number;
  error?: string;
}

export class SimulationExecutorService {
  /**
   * Execute a market order in simulation mode
   */
  async executeOrder(request: OrderRequest): Promise<ExecutionResult> {
    console.log(`📝 Executing ${request.side} order: ${request.quantity} ${request.symbol} @ $${request.price.toFixed(2)}`);

    try {
      // 1. Create the order
      const order = await prisma.order.create({
        data: {
          symbol: request.symbol,
          side: request.side,
          quantity: new Decimal(request.quantity),
          order_type: 'MARKET',
          status: 'PENDING',
          submitted_at: new Date(),
        },
      });

      // 2. Simulate instant fill (in real mode, this would wait for broker confirmation)
      const fill = await prisma.fill.create({
        data: {
          order_id: order.id,
          symbol: request.symbol,
          side: request.side,
          quantity: new Decimal(request.quantity),
          price: new Decimal(request.price),
          filled_at: new Date(),
        },
      });

      // 3. Update order status
      await prisma.order.update({
        where: { id: order.id },
        data: {
          status: 'FILLED',
          filled_quantity: new Decimal(request.quantity),
          average_fill_price: new Decimal(request.price),
          filled_at: new Date(),
        },
      });

      // 4. Handle position logic
      let positionId: number;

      if (request.side === 'BUY') {
        positionId = await this.openPosition(request, fill.id);
      } else {
        positionId = await this.closePosition(request.symbol, request.quantity, request.price, fill.id);
      }

      // 5. Update portfolio
      await this.updatePortfolio();

      // 6. Log event
      await prisma.eventLog.create({
        data: {
          event_type: 'ORDER_FILLED',
          severity: 'INFO',
          message: `${request.side} ${request.quantity} ${request.symbol} @ $${request.price.toFixed(2)}`,
          metadata: { orderId: order.id, fillId: fill.id, positionId } as any,
          timestamp: new Date(),
        },
      });

      console.log(`✅ Order executed: ${request.side} ${request.quantity} ${request.symbol}`);

      return {
        success: true,
        orderId: order.id,
        fillId: fill.id,
        positionId,
      };
    } catch (error) {
      console.error('❌ Order execution failed:', error);

      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * Open a new position (BUY order)
   */
  private async openPosition(request: OrderRequest, fillId: number): Promise<number> {
    const stopLossPrice = request.stopLossPct
      ? request.price * (1 - request.stopLossPct / 100)
      : undefined;

    const takeProfitPrice = request.takeProfitPct
      ? request.price * (1 + request.takeProfitPct / 100)
      : undefined;

    const position = await prisma.position.create({
      data: {
        symbol: request.symbol,
        entry_fill_id: fillId,
        quantity: new Decimal(request.quantity),
        entry_price: new Decimal(request.price),
        entry_timestamp: new Date(),
        stop_loss_price: stopLossPrice ? new Decimal(stopLossPrice) : null,
        take_profit_price: takeProfitPrice ? new Decimal(takeProfitPrice) : null,
        status: 'OPEN',
      },
    });

    console.log(`📈 Opened position: ${request.quantity} ${request.symbol} @ $${request.price.toFixed(2)}`);
    if (stopLossPrice) console.log(`   Stop-loss: $${stopLossPrice.toFixed(2)}`);
    if (takeProfitPrice) console.log(`   Take-profit: $${takeProfitPrice.toFixed(2)}`);

    return position.id;
  }

  /**
   * Close an existing position (SELL order)
   */
  private async closePosition(symbol: string, quantity: number, price: number, fillId: number): Promise<number> {
    // Find the open position for this symbol
    const position = await prisma.position.findFirst({
      where: {
        symbol,
        status: 'OPEN',
      },
      orderBy: { entry_timestamp: 'asc' }, // FIFO
    });

    if (!position) {
      throw new Error(`No open position found for ${symbol}`);
    }

    // Calculate P&L
    const entryPrice = position.entry_price.toNumber();
    const exitPrice = price;
    const positionQuantity = position.quantity.toNumber();
    const realizedPnL = (exitPrice - entryPrice) * positionQuantity;
    const returnPct = ((exitPrice - entryPrice) / entryPrice) * 100;

    // Update position
    await prisma.position.update({
      where: { id: position.id },
      data: {
        exit_fill_id: fillId,
        exit_price: new Decimal(exitPrice),
        exit_timestamp: new Date(),
        realized_pnl: new Decimal(realizedPnL),
        return_pct: new Decimal(returnPct),
        status: 'CLOSED',
      },
    });

    // Create trade record
    await prisma.trade.create({
      data: {
        position_id: position.id,
        symbol,
        entry_timestamp: position.entry_timestamp,
        exit_timestamp: new Date(),
        quantity: position.quantity,
        entry_price: position.entry_price,
        exit_price: new Decimal(exitPrice),
        realized_pnl: new Decimal(realizedPnL),
        return_pct: new Decimal(returnPct),
      },
    });

    const emoji = realizedPnL >= 0 ? '💰' : '📉';
    console.log(`${emoji} Closed position: ${symbol} | P&L: $${realizedPnL.toFixed(2)} (${returnPct.toFixed(2)}%)`);

    return position.id;
  }

  /**
   * Check all open positions for stop-loss or take-profit triggers
   */
  async checkPositionTriggers(currentPrices: Map<string, number>): Promise<void> {
    const openPositions = await prisma.position.findMany({
      where: { status: 'OPEN' },
    });

    for (const position of openPositions) {
      const currentPrice = currentPrices.get(position.symbol);
      if (!currentPrice) continue;

      const stopLoss = position.stop_loss_price?.toNumber();
      const takeProfit = position.take_profit_price?.toNumber();

      // Check stop-loss
      if (stopLoss && currentPrice <= stopLoss) {
        console.log(`🛑 Stop-loss triggered for ${position.symbol}: $${currentPrice.toFixed(2)} <= $${stopLoss.toFixed(2)}`);
        await this.executeOrder({
          symbol: position.symbol,
          side: 'SELL',
          quantity: position.quantity.toNumber(),
          price: currentPrice,
          rationale: 'Stop-loss triggered',
        });
      }
      // Check take-profit
      else if (takeProfit && currentPrice >= takeProfit) {
        console.log(`🎯 Take-profit triggered for ${position.symbol}: $${currentPrice.toFixed(2)} >= $${takeProfit.toFixed(2)}`);
        await this.executeOrder({
          symbol: position.symbol,
          side: 'SELL',
          quantity: position.quantity.toNumber(),
          price: currentPrice,
          rationale: 'Take-profit triggered',
        });
      }
    }
  }

  /**
   * Update portfolio summary
   */
  private async updatePortfolio(): Promise<void> {
    // Get all open positions
    const openPositions = await prisma.position.findMany({
      where: { status: 'OPEN' },
    });

    // Calculate positions value (need current prices, use entry prices as fallback)
    let totalPositionsValue = 0;
    for (const position of openPositions) {
      // In reality, we'd fetch current market price here
      // For now, use entry price (P&L will be calculated when closing)
      totalPositionsValue += position.quantity.toNumber() * position.entry_price.toNumber();
    }

    // Get all closed trades to calculate total realized P&L
    const allTrades = await prisma.trade.findMany();
    const totalRealizedPnL = allTrades.reduce((sum, trade) => sum + trade.realized_pnl.toNumber(), 0);

    // Calculate portfolio values
    const initialCapital = parseFloat(process.env.INITIAL_CAPITAL || '100000');
    const cashBalance = initialCapital + totalRealizedPnL - totalPositionsValue;
    const totalEquity = cashBalance + totalPositionsValue;
    const totalReturnPct = ((totalEquity - initialCapital) / initialCapital) * 100;

    // Update or create portfolio record
    await prisma.portfolio.upsert({
      where: { id: 1 }, // Single portfolio for simulation
      update: {
        total_equity: new Decimal(totalEquity),
        cash_balance: new Decimal(cashBalance),
        positions_value: new Decimal(totalPositionsValue),
        total_pnl: new Decimal(totalRealizedPnL),
        total_return_pct: new Decimal(totalReturnPct),
        last_updated: new Date(),
      },
      create: {
        id: 1,
        total_equity: new Decimal(totalEquity),
        cash_balance: new Decimal(cashBalance),
        positions_value: new Decimal(totalPositionsValue),
        total_pnl: new Decimal(totalRealizedPnL),
        total_return_pct: new Decimal(totalReturnPct),
        last_updated: new Date(),
      },
    });

    // Create snapshot for historical tracking
    await prisma.portfolioSnapshot.create({
      data: {
        timestamp: new Date(),
        total_equity: new Decimal(totalEquity),
        cash_balance: new Decimal(cashBalance),
        positions_value: new Decimal(totalPositionsValue),
        open_positions: openPositions.length,
      },
    });

    console.log(`💼 Portfolio updated: Equity=$${totalEquity.toFixed(2)}, Cash=$${cashBalance.toFixed(2)}, Positions=$${totalPositionsValue.toFixed(2)}`);
  }

  /**
   * Get current portfolio summary
   */
  async getPortfolioSummary() {
    const portfolio = await prisma.portfolio.findFirst({
      orderBy: { last_updated: 'desc' },
    });

    const openPositions = await prisma.position.findMany({
      where: { status: 'OPEN' },
    });

    const todayTrades = await prisma.trade.findMany({
      where: {
        exit_timestamp: {
          gte: new Date(new Date().setHours(0, 0, 0, 0)),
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
