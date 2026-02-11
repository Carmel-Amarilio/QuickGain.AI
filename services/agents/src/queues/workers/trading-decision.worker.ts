import 'dotenv/config';
import { Job } from 'bullmq';
import { PrismaClient } from '@prisma/client';
import { RiskManagerService } from '../../services/risk-manager.service.js';
import { SimulationExecutorService } from '../../services/simulation-executor.service.js';
import { FinnhubService } from '../../services/finnhub.service.js';

const prisma = new PrismaClient();
const riskManager = new RiskManagerService();
const executor = new SimulationExecutorService();
const finnhub = new FinnhubService();

const MIN_AI_CONFIDENCE = 0.6; // Minimum confidence to act on AI decision

export async function tradingDecisionWorker(job: Job) {
  console.log(`💡 [TradingDecision] Processing job ${job.id}`);

  try {
    // 1. Fetch recent AI decisions (last 5 minutes) that haven't been executed yet
    const recentDecisions = await prisma.agentDecision.findMany({
      where: {
        timestamp: {
          gte: new Date(Date.now() - 5 * 60 * 1000),
        },
        orders: {
          none: {}, // No orders created yet = unprocessed
        },
      },
      orderBy: { confidence: 'desc' },
      include: {
        symbol: true,
      },
    });

    if (recentDecisions.length === 0) {
      console.log('⚠️  No unprocessed AI decisions found');
      return { status: 'completed', tradesExecuted: 0 };
    }

    console.log(`📋 Processing ${recentDecisions.length} AI decisions`);

    let tradesExecuted = 0;

    for (const decision of recentDecisions) {
      try {
        const symbolName = decision.symbol.symbol;

        // Skip low-confidence decisions
        if (decision.confidence < MIN_AI_CONFIDENCE) {
          console.log(`⏭️  Skipping ${symbolName}: Low confidence ${(decision.confidence * 100).toFixed(0)}%`);
          continue;
        }

        // Skip HOLD decisions
        if (decision.action === 'HOLD') {
          console.log(`⏭️  Skipping ${symbolName}: AI decision is HOLD`);
          continue;
        }

        // Get current market price
        const quote = await finnhub.getQuote(symbolName);
        const currentPrice = quote.c;

        if (currentPrice === 0) {
          console.log(`⚠️  ${symbolName}: Market closed or invalid price`);
          continue;
        }

        // Handle BUY decision
        if (decision.action === 'BUY') {
          await handleBuyDecision(decision, symbolName, currentPrice);
          tradesExecuted++;
        }
        // Handle SELL decision
        else if (decision.action === 'SELL') {
          await handleSellDecision(decision, symbolName, currentPrice);
          tradesExecuted++;
        }
      } catch (error) {
        console.error(`❌ Error processing decision for ${decision.symbol}:`, error);
      }
    }

    console.log(`✅ Trading decisions completed: ${tradesExecuted} trades executed`);

    return {
      status: 'completed',
      tradesExecuted,
      timestamp: new Date().toISOString(),
    };
  } catch (error) {
    console.error('❌ Trading decision worker error:', error);
    throw error;
  }
}

/**
 * Handle BUY decision from AI
 */
async function handleBuyDecision(decision: any, symbolName: string, currentPrice: number) {
  console.log(`🟢 Processing BUY for ${symbolName}: AI confidence ${(decision.confidence * 100).toFixed(0)}%`);

  // Calculate optimal position size
  const quantity = await riskManager.calculateOptimalPositionSize(
    symbolName,
    currentPrice,
    decision.stopLossPct,
    decision.takeProfitPct
  );

  if (quantity === 0) {
    console.log(`⚠️  ${symbolName}: Position size calculated as 0, skipping`);
    return;
  }

  // Validate trade with risk manager
  const riskCheck = await riskManager.validateTrade({
    symbol: symbolName,
    action: 'BUY',
    quantity,
    price: currentPrice,
    stopLossPct: decision.stopLossPct,
    takeProfitPct: decision.takeProfitPct,
  });

  if (!riskCheck.approved) {
    console.log(`🚫 ${symbolName} BUY rejected by risk manager: ${riskCheck.reason}`);

    // Log rejection
    await prisma.eventLog.create({
      data: {
        eventType: 'TRADE_REJECTED',
        severity: 'WARNING',
        message: `${symbolName} BUY rejected: ${riskCheck.reason}`,
        metadata: { decisionId: decision.id, quantity, price: currentPrice } as any,
        timestamp: new Date(),
      },
    });

    // Try with adjusted quantity if suggested
    if (riskCheck.adjustedQuantity && riskCheck.adjustedQuantity > 0) {
      console.log(`🔄 Retrying with adjusted quantity: ${riskCheck.adjustedQuantity}`);
      const retryResult = await executor.executeOrder({
        symbol: symbolName,
        side: 'BUY',
        quantity: riskCheck.adjustedQuantity,
        price: currentPrice,
        stopLossPct: decision.stopLossPct,
        takeProfitPct: decision.takeProfitPct,
        rationale: decision.rationale,
      });

      if (retryResult.success) {
        console.log(`✅ ${symbolName} BUY executed with adjusted quantity`);
      }
    }

    return;
  }

  // Execute the trade
  const result = await executor.executeOrder({
    symbol: symbolName,
    side: 'BUY',
    quantity,
    price: currentPrice,
    stopLossPct: decision.stopLossPct,
    takeProfitPct: decision.takeProfitPct,
    rationale: decision.rationale,
  });

  if (result.success) {
    console.log(`✅ ${symbolName} BUY executed: ${quantity} shares @ $${currentPrice.toFixed(2)}`);
  } else {
    console.error(`❌ ${symbolName} BUY failed: ${result.error}`);
  }
}

/**
 * Handle SELL decision from AI
 */
async function handleSellDecision(decision: any, symbolName: string, currentPrice: number) {
  console.log(`🔴 Processing SELL for ${symbolName}: AI confidence ${(decision.confidence * 100).toFixed(0)}%`);

  // Check if we have an open position
  const position = await prisma.position.findUnique({
    where: {
      symbolId: decision.symbolId,
    },
  });

  if (!position) {
    console.log(`⚠️  ${symbolName}: No open position to sell`);
    return;
  }

  const quantity = position.quantity;

  // Validate trade with risk manager (less strict for sells)
  const riskCheck = await riskManager.validateTrade({
    symbol: symbolName,
    action: 'SELL',
    quantity,
    price: currentPrice,
    stopLossPct: 0, // Not relevant for sells
    takeProfitPct: 0,
  });

  if (!riskCheck.approved) {
    console.log(`🚫 ${symbolName} SELL rejected: ${riskCheck.reason}`);
    return;
  }

  // Execute the sell
  const result = await executor.executeOrder({
    symbol: symbolName,
    side: 'SELL',
    quantity,
    price: currentPrice,
    rationale: decision.rationale,
  });

  if (result.success) {
    console.log(`✅ ${symbolName} SELL executed: ${quantity} shares @ $${currentPrice.toFixed(2)}`);
  } else {
    console.error(`❌ ${symbolName} SELL failed: ${result.error}`);
  }
}
