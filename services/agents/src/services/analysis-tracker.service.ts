import { prismaClient as prisma } from '../lib/prisma.js';

/**
 * Analysis Tracker Service
 *
 * Tracks the complete decision pipeline for transparency:
 * - Stage A: All stocks scored (even those that didn't qualify)
 * - Stage B: All AI decisions (including HOLD with reasons)
 */

export interface AnalysisResult {
  symbol: string;
  timestamp: Date;

  // Stage A: Quantitative Scoring
  stageA: {
    technicalScore: number;
    eventScore: number;
    compositeScore: number;
    passedThreshold: boolean;
    threshold: number;
    indicators: {
      rsi?: number;
      macdHistogram?: number;
      emaCrossover?: string;
      vwapDistance?: number;
    };
    triggers?: Array<{
      type: string;
      score: number;
    }>;
  };

  // Stage B: AI Decision (if qualified)
  stageB?: {
    analyzed: boolean;
    action: 'BUY' | 'SELL' | 'HOLD';
    confidence: number;
    confidencePct: string;
    rationale: string;
    recommendedAction: boolean; // true if BUY/SELL with >60% confidence
    whyNotRecommended?: string; // Explanation if not recommended
  };
}

export class AnalysisTrackerService {
  /**
   * Record complete analysis result
   */
  static async recordAnalysis(result: AnalysisResult): Promise<void> {
    try {
      // Determine why stock was not recommended
      let whyNotRecommended: string | undefined;

      if (!result.stageA.passedThreshold) {
        whyNotRecommended = `Score too low: ${result.stageA.compositeScore.toFixed(1)} (threshold: ${result.stageA.threshold})`;
      } else if (result.stageB) {
        if (result.stageB.action === 'HOLD') {
          whyNotRecommended = `AI recommends HOLD: ${result.stageB.rationale.substring(0, 100)}`;
        } else if (result.stageB.confidence < 0.6) {
          whyNotRecommended = `Low confidence (${result.stageB.confidencePct}): ${result.stageB.rationale.substring(0, 100)}`;
        }
      }

      // Store in event log for easy querying
      await prisma.eventLog.create({
        data: {
          level: result.stageB?.recommendedAction ? 'INFO' : 'INFO',
          category: 'DECISION',
          message: `${result.symbol}: ${result.stageB?.action || 'Not analyzed'} - ${result.stageB?.confidencePct || result.stageA.compositeScore.toFixed(1) + ' score'}`,
          metadata: {
            type: 'analysis_result',
            symbol: result.symbol,
            stageA: result.stageA,
            stageB: result.stageB,
            whyNotRecommended,
            recommended: result.stageB?.recommendedAction || false,
          } as any,
        },
      });
    } catch (error) {
      console.error('Failed to record analysis:', error);
    }
  }

  /**
   * Get recent analysis results with filtering
   */
  static async getRecentAnalysis(options: {
    limit?: number;
    showOnlyRecommended?: boolean;
    showOnlyNotRecommended?: boolean;
    minScore?: number;
    symbol?: string;
  } = {}): Promise<AnalysisResult[]> {
    const {
      limit = 100,
      showOnlyRecommended = false,
      showOnlyNotRecommended = false,
      minScore,
      symbol,
    } = options;

    const logs = await prisma.eventLog.findMany({
      where: {
        category: 'DECISION',
        ...(symbol && {
          message: {
            contains: symbol,
          },
        }),
      },
      orderBy: { timestamp: 'desc' },
      take: limit * 2, // Get more to filter
    });

    const results = logs
      .filter(log => (log.metadata as any)?.type === 'analysis_result')
      .map(log => {
        const metadata = log.metadata as any;
        return {
          symbol: metadata.symbol,
          timestamp: log.timestamp,
          stageA: metadata.stageA,
          stageB: metadata.stageB,
        } as AnalysisResult;
      })
      .filter(result => {
        if (showOnlyRecommended && !result.stageB?.recommendedAction) return false;
        if (showOnlyNotRecommended && result.stageB?.recommendedAction) return false;
        if (minScore && result.stageA.compositeScore < minScore) return false;
        return true;
      })
      .slice(0, limit);

    return results;
  }

  /**
   * Get analysis summary statistics
   */
  static async getAnalysisSummary(hours: number = 24): Promise<{
    totalAnalyzed: number;
    passedStageA: number;
    analyzedByAI: number;
    recommended: number;
    notRecommendedReasons: Array<{ reason: string; count: number }>;
    averageScore: number;
    averageConfidence: number;
  }> {
    const cutoff = new Date(Date.now() - hours * 60 * 60 * 1000);

    const logs = await prisma.eventLog.findMany({
      where: {
        category: 'DECISION',
        timestamp: { gte: cutoff },
      },
    });

    const results = logs
      .filter(log => (log.metadata as any)?.type === 'analysis_result')
      .map(log => log.metadata as any);

    const totalAnalyzed = results.length;
    const passedStageA = results.filter(r => r.stageA.passedThreshold).length;
    const analyzedByAI = results.filter(r => r.stageB?.analyzed).length;
    const recommended = results.filter(r => r.stageB?.recommendedAction).length;

    // Group reasons why not recommended
    const reasonCounts = new Map<string, number>();
    results.forEach(r => {
      if (r.whyNotRecommended) {
        const key = r.whyNotRecommended.split(':')[0]; // Get main reason
        reasonCounts.set(key, (reasonCounts.get(key) || 0) + 1);
      }
    });

    const notRecommendedReasons = Array.from(reasonCounts.entries())
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count);

    const avgScore =
      results.reduce((sum, r) => sum + r.stageA.compositeScore, 0) / totalAnalyzed || 0;

    const aiResults = results.filter(r => r.stageB);
    const avgConfidence =
      aiResults.reduce((sum, r) => sum + r.stageB.confidence, 0) / aiResults.length || 0;

    return {
      totalAnalyzed,
      passedStageA,
      analyzedByAI,
      recommended,
      notRecommendedReasons,
      averageScore: parseFloat(avgScore.toFixed(2)),
      averageConfidence: parseFloat((avgConfidence * 100).toFixed(2)),
    };
  }

  /**
   * Get detailed breakdown for a specific symbol
   */
  static async getSymbolAnalysis(symbol: string, limit: number = 10): Promise<{
    symbol: string;
    recentAnalyses: Array<{
      timestamp: Date;
      score: number;
      passed: boolean;
      aiAction?: string;
      confidence?: number;
      rationale?: string;
      recommended: boolean;
      reason?: string;
    }>;
    summary: {
      timesAnalyzed: number;
      timesPassedStageA: number;
      timesSentToAI: number;
      timesRecommended: number;
      averageScore: number;
      lastRecommendation?: {
        action: string;
        confidence: number;
        when: Date;
      };
    };
  }> {
    const logs = await prisma.eventLog.findMany({
      where: {
        category: 'DECISION',
        message: {
          startsWith: symbol + ':',
        },
      },
      orderBy: { timestamp: 'desc' },
      take: limit,
    });

    const analyses = logs
      .filter(log => (log.metadata as any)?.type === 'analysis_result')
      .map(log => {
        const m = log.metadata as any;
        return {
          timestamp: log.timestamp,
          score: m.stageA.compositeScore,
          passed: m.stageA.passedThreshold,
          aiAction: m.stageB?.action,
          confidence: m.stageB?.confidence,
          rationale: m.stageB?.rationale,
          recommended: m.stageB?.recommendedAction || false,
          reason: m.whyNotRecommended,
        };
      });

    const timesAnalyzed = analyses.length;
    const timesPassedStageA = analyses.filter(a => a.passed).length;
    const timesSentToAI = analyses.filter(a => a.aiAction).length;
    const timesRecommended = analyses.filter(a => a.recommended).length;
    const averageScore =
      analyses.reduce((sum, a) => sum + a.score, 0) / timesAnalyzed || 0;

    const lastRecommendedAnalysis = analyses.find(a => a.recommended);
    const lastRecommendation = lastRecommendedAnalysis
      ? {
          action: lastRecommendedAnalysis.aiAction!,
          confidence: lastRecommendedAnalysis.confidence!,
          when: lastRecommendedAnalysis.timestamp,
        }
      : undefined;

    return {
      symbol,
      recentAnalyses: analyses,
      summary: {
        timesAnalyzed,
        timesPassedStageA,
        timesSentToAI,
        timesRecommended,
        averageScore: parseFloat(averageScore.toFixed(2)),
        lastRecommendation,
      },
    };
  }
}
