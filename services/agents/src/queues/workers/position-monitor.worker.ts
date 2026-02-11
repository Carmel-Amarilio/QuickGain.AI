import 'dotenv/config';
import { Job } from 'bullmq';
import { PrismaClient } from '@prisma/client';
import { SimulationExecutorService } from '../../services/simulation-executor.service.js';
import { FinnhubService } from '../../services/finnhub.service.js';

const prisma = new PrismaClient();
const executor = new SimulationExecutorService();
const finnhub = new FinnhubService();

export async function positionMonitorWorker(job: Job) {
  console.log(`👀 [PositionMonitor] Processing job ${job.id}`);

  try {
    // 1. Get all open positions (all existing positions are open)
    const openPositions = await prisma.position.findMany({
      include: {
        symbol: true,
      },
    });

    if (openPositions.length === 0) {
      console.log('⚠️  No open positions to monitor');
      return { status: 'completed', triggersChecked: 0 };
    }

    console.log(`📊 Monitoring ${openPositions.length} open positions`);

    // 2. Fetch current prices for all symbols
    const symbolNames = [...new Set(openPositions.map((p) => p.symbol.symbol))];
    const quotes = await finnhub.getBatchQuotes(symbolNames);

    // 3. Build price map
    const currentPrices = new Map<string, number>();
    for (const [symbolName, quote] of quotes.entries()) {
      currentPrices.set(symbolName, quote.c);
    }

    // 4. Check each position for triggers and update unrealized P&L
    let triggersHit = 0;

    for (const position of openPositions) {
      const symbolName = position.symbol.symbol;
      const currentPrice = currentPrices.get(symbolName);
      if (!currentPrice || currentPrice === 0) {
        console.log(`⚠️  ${symbolName}: No valid price available`);
        continue;
      }

      const entryPrice = position.avgEntryPrice;
      const quantity = position.quantity;
      const unrealizedPnL = (currentPrice - entryPrice) * quantity;
      const unrealizedPct = ((currentPrice - entryPrice) / entryPrice) * 100;

      console.log(`  ${symbolName}: $${currentPrice.toFixed(2)} | P&L: $${unrealizedPnL.toFixed(2)} (${unrealizedPct.toFixed(2)}%)`);

      // Check stop-loss
      const stopLoss = position.stopLoss;
      if (stopLoss && currentPrice <= stopLoss) {
        console.log(`🛑 Stop-loss triggered for ${symbolName}: $${currentPrice.toFixed(2)} <= $${stopLoss.toFixed(2)}`);

        await executor.executeOrder({
          symbol: symbolName,
          side: 'SELL',
          quantity,
          price: currentPrice,
          rationale: `Stop-loss triggered at $${stopLoss.toFixed(2)}`,
        });

        triggersHit++;
        continue; // Don't check take-profit if stop-loss hit
      }

      // Check take-profit
      const takeProfit = position.takeProfit;
      if (takeProfit && currentPrice >= takeProfit) {
        console.log(`🎯 Take-profit triggered for ${symbolName}: $${currentPrice.toFixed(2)} >= $${takeProfit.toFixed(2)}`);

        await executor.executeOrder({
          symbol: symbolName,
          side: 'SELL',
          quantity,
          price: currentPrice,
          rationale: `Take-profit triggered at $${takeProfit.toFixed(2)}`,
        });

        triggersHit++;
        continue;
      }

      // Update unrealized P&L (for display purposes)
      await prisma.position.update({
        where: { id: position.id },
        data: {
          currentPrice,
          unrealizedPnL,
          unrealizedPnLPct: unrealizedPct,
          marketValue: quantity * currentPrice,
        },
      });
    }

    // 5. Update portfolio with latest prices
    await updatePortfolioWithCurrentPrices(openPositions, currentPrices);

    console.log(`✅ Position monitoring completed: ${triggersHit} triggers hit`);

    return {
      status: 'completed',
      positionsMonitored: openPositions.length,
      triggersHit,
      timestamp: new Date().toISOString(),
    };
  } catch (error) {
    console.error('❌ Position monitor worker error:', error);
    throw error;
  }
}

/**
 * Update portfolio with current market prices
 */
async function updatePortfolioWithCurrentPrices(
  openPositions: any[],
  currentPrices: Map<string, number>
) {
  // Calculate total positions value at current prices
  let totalPositionsValue = 0;
  let totalUnrealizedPnL = 0;

  for (const position of openPositions) {
    const currentPrice = currentPrices.get(position.symbol);
    if (!currentPrice) continue;

    const quantity = position.quantity.toNumber();
    const entryPrice = position.entry_price.toNumber();
    const positionValue = quantity * currentPrice;
    const unrealizedPnL = (currentPrice - entryPrice) * quantity;

    totalPositionsValue += positionValue;
    totalUnrealizedPnL += unrealizedPnL;
  }

  // Get realized P&L from closed trades
  const allTrades = await prisma.trade.findMany();
  const totalRealizedPnL = allTrades.reduce((sum, trade) => sum + trade.realized_pnl.toNumber(), 0);

  // Calculate portfolio values
  const initialCapital = parseFloat(process.env.INITIAL_CAPITAL || '100000');
  const cashBalance = initialCapital + totalRealizedPnL - totalPositionsValue;
  const totalEquity = cashBalance + totalPositionsValue;
  const totalPnL = totalRealizedPnL + totalUnrealizedPnL;
  const totalReturnPct = ((totalEquity - initialCapital) / initialCapital) * 100;

  // Update portfolio
  await prisma.portfolio.upsert({
    where: { id: 1 },
    update: {
      total_equity: totalEquity,
      cash_balance: cashBalance,
      positions_value: totalPositionsValue,
      total_pnl: totalPnL,
      total_return_pct: totalReturnPct,
      last_updated: new Date(),
    },
    create: {
      id: 1,
      total_equity: totalEquity,
      cash_balance: cashBalance,
      positions_value: totalPositionsValue,
      total_pnl: totalPnL,
      total_return_pct: totalReturnPct,
      last_updated: new Date(),
    },
  });

  const emoji = totalPnL >= 0 ? '📈' : '📉';
  console.log(`${emoji} Portfolio: Equity=$${totalEquity.toFixed(2)} | P&L=$${totalPnL.toFixed(2)} (${totalReturnPct.toFixed(2)}%)`);
}
