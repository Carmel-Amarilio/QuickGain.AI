import { Injectable } from '@nestjs/common';

@Injectable()
export class UniverseService {
  /**
   * Get current universe snapshot
   */
  async getCurrentUniverse() {
    return {
      pinnedSymbols: [],
      hotSymbols: [],
      timestamp: new Date(),
    };
  }

  /**
   * Rebuild universe (run discovery)
   */
  async rebuildUniverse() {
    return { success: true, message: 'Universe rebuild initiated' };
  }

  /**
   * Get latest hotness scores
   */
  async getLatestHotnessScores() {
    return [];
  }

  /**
   * Get hotness score for specific symbol
   */
  async getSymbolHotness(symbol: string) {
    return { symbol, hotnessScore: 0, timestamp: new Date() };
  }

  /**
   * Get all pinned symbols
   */
  async getAllPinned() {
    return [];
  }

  /**
   * Sync pinned symbols with positions
   */
  async syncPinnedSymbols() {
    return { synced: 0, message: 'Sync completed' };
  }

  /**
   * Get pinned symbols statistics
   */
  async getPinnedStats() {
    return {
      totalPinned: 0,
      withPositions: 0,
      withoutPositions: 0,
    };
  }

  /**
   * Scan market (run scanner)
   */
  async scanMarket() {
    return { success: true, message: 'Scan initiated' };
  }

  /**
   * Get scanner statistics
   */
  async getScannerStats() {
    return {
      totalScanned: 0,
      currentWindow: {
        scanned: 0,
        budgetUsed: 0,
        cycleWindowMinutes: 15,
      },
      recentSessions: [],
    };
  }

  /**
   * Get recent scan sessions
   */
  async getRecentScans() {
    return [];
  }

  /**
   * Get all API rate limit statuses
   */
  async getRateLimitStatuses() {
    return [];
  }

  /**
   * Get current scanner metrics for dashboard
   */
  async getScannerMetrics() {
    const now = new Date();
    const cycleWindowMinutes = 15;
    const windowMillis = cycleWindowMinutes * 60 * 1000;

    // Calculate the current 15-minute window boundary
    // Example: if it's 13:42, this gives us 13:30
    const windowStartTime = new Date(
      Math.floor(now.getTime() / windowMillis) * windowMillis
    );

    // Next reset is exactly 15 minutes after window start
    const nextResetTime = new Date(windowStartTime.getTime() + windowMillis);

    const prisma = (await import('@prisma/client')).PrismaClient;
    const prismaClient = new prisma();

    // Count scans in current window from stage_a_scores
    const scansInWindow = await prismaClient.stageAScore.count({
      where: {
        timestamp: {
          gte: windowStartTime,
          lt: nextResetTime,
        },
      },
    });

    // Count decisions (tier 3 - AI analysis) in current window
    const decisionsInWindow = await prismaClient.agentDecision.count({
      where: {
        timestamp: {
          gte: windowStartTime,
          lt: nextResetTime,
        },
      },
    });

    // Estimate tier breakdown (these are approximations)
    // Tier 1 (quote-only) is typically the bulk
    const tier3LlmCount = decisionsInWindow;
    const tier2Count = Math.max(0, Math.floor(scansInWindow * 0.2) - tier3LlmCount);
    const tier1Count = scansInWindow - tier2Count - tier3LlmCount;

    const requestsUsed = scansInWindow;
    const totalBudget = 900; // 60 req/min * 15 min
    const requestsRemaining = totalBudget - requestsUsed;
    const utilizationPct = (requestsUsed / totalBudget) * 100;

    return {
      cycleWindowMinutes,
      totalBudget,
      requestsUsed,
      requestsRemaining,
      utilizationPct,
      tier1Count,
      tier2Count,
      tier3LlmCount,
      symbolsScannedTotal: scansInWindow,
      nextResetTime: nextResetTime.toISOString(),
      windowStartTime: windowStartTime.toISOString(),
    };
  }

  /**
   * Get AI decision summary for current cycle
   */
  async getDecisionsSummary() {
    const prisma = (await import('@prisma/client')).PrismaClient;
    const prismaClient = new prisma();

    // Get decisions from the last cycle window (15 minutes)
    const cycleWindowMinutes = 15;
    const cutoffTime = new Date(Date.now() - cycleWindowMinutes * 60 * 1000);

    const decisions = await prismaClient.agentDecision.findMany({
      where: {
        timestamp: { gte: cutoffTime },
      },
      include: {
        symbol: true,
      },
      orderBy: {
        confidence: 'desc',
      },
    });

    // Calculate summary
    const buyCount = decisions.filter(d => d.action === 'BUY').length;
    const sellCount = decisions.filter(d => d.action === 'SELL').length;
    const holdCount = decisions.filter(d => d.action === 'HOLD').length;

    const avgConfidence = decisions.length > 0
      ? decisions.reduce((sum, d) => sum + d.confidence, 0) / decisions.length
      : 0;

    const highestConfidence = decisions.length > 0
      ? Math.max(...decisions.map(d => d.confidence))
      : 0;

    const lowestConfidence = decisions.length > 0
      ? Math.min(...decisions.map(d => d.confidence))
      : 0;

    // Top 5 symbols by confidence (deduplicated - only latest per symbol)
    const seenSymbols = new Set();
    const topSymbols = decisions
      .filter(d => {
        if (seenSymbols.has(d.symbol.symbol)) {
          return false;
        }
        seenSymbols.add(d.symbol.symbol);
        return true;
      })
      .slice(0, 5)
      .map(d => ({
        symbol: d.symbol.symbol,
        action: d.action,
        confidence: d.confidence,
        confidencePct: (d.confidence * 100).toFixed(1),
        rationale: d.rationale.substring(0, 100),
      }));

    return {
      totalDecisions: decisions.length,
      buyCount,
      sellCount,
      holdCount,
      avgConfidence,
      avgConfidencePct: (avgConfidence * 100).toFixed(1),
      highestConfidence,
      highestConfidencePct: (highestConfidence * 100).toFixed(1),
      lowestConfidence,
      lowestConfidencePct: (lowestConfidence * 100).toFixed(1),
      topSymbols,
    };
  }

  /**
   * Get pinned symbols risk overview
   */
  async getPinnedRiskOverview() {
    const prisma = (await import('@prisma/client')).PrismaClient;
    const prismaClient = new prisma();

    // Get open positions
    const openPositions = await prismaClient.position.findMany({
      include: { symbol: true },
    });

    // Get all pinned symbols
    const pinned: any[] = [];

    // Calculate risk metrics
    let nearStopLossCount = 0;
    let nearTakeProfitCount = 0;

    for (const position of openPositions) {
      if (position.stopLoss) {
        const distanceToSL = Math.abs((position.currentPrice - position.stopLoss) / position.currentPrice) * 100;
        if (distanceToSL < 2) nearStopLossCount++; // Within 2% of SL
      }

      if (position.takeProfit) {
        const distanceToTP = Math.abs((position.currentPrice - position.takeProfit) / position.currentPrice) * 100;
        if (distanceToTP < 2) nearTakeProfitCount++; // Within 2% of TP
      }
    }

    return {
      openPositions: openPositions.length,
      pinnedCount: pinned.length,
      nearStopLossCount,
      nearTakeProfitCount,
      positions: openPositions.map(p => ({
        symbol: p.symbol.symbol,
        quantity: p.quantity,
        avgEntryPrice: p.avgEntryPrice,
        currentPrice: p.currentPrice,
        unrealizedPnL: p.unrealizedPnL,
        unrealizedPnLPct: p.unrealizedPnLPct,
        stopLoss: p.stopLoss,
        takeProfit: p.takeProfit,
      })),
    };
  }
}
