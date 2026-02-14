import { Injectable } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class AnalysisService {
  private prisma: PrismaClient;

  constructor() {
    this.prisma = new PrismaClient();
  }

  async getRecentAnalysis(options: {
    limit?: number;
    showOnlyRecommended?: boolean;
    showOnlyNotRecommended?: boolean;
    minScore?: number;
    symbol?: string;
  }) {
    const limit = options.limit || 20;
    const where: any = {};

    // Filter by recommendation status
    if (options.showOnlyRecommended) {
      where.passedToStageB = true;
    } else if (options.showOnlyNotRecommended) {
      where.passedToStageB = false;
    }

    // Filter by minimum score
    if (options.minScore !== undefined) {
      where.compositeScore = { gte: options.minScore };
    }

    // Filter by symbol
    if (options.symbol) {
      const symbol = await this.prisma.symbol.findUnique({
        where: { symbol: options.symbol },
      });
      if (symbol) {
        where.symbolId = symbol.id;
      }
    }

    const scores = await this.prisma.stageAScore.findMany({
      where,
      include: {
        symbol: true,
      },
      orderBy: {
        timestamp: 'desc',
      },
      take: limit,
    });

    return scores.map((s) => ({
      symbol: s.symbol.symbol,
      compositeScore: s.compositeScore,
      technicalScore: s.technicalScore,
      eventScore: s.eventScore,
      passedToStageB: s.passedToStageB,
      indicators: s.indicators,
      triggers: s.triggers,
      timestamp: s.timestamp,
    }));
  }

  async getSummary(hours?: number) {
    const hoursAgo = hours || 24;
    const cutoffTime = new Date(Date.now() - hoursAgo * 60 * 60 * 1000);

    const scores = await this.prisma.stageAScore.findMany({
      where: {
        timestamp: { gte: cutoffTime },
      },
    });

    const recommended = scores.filter((s) => s.passedToStageB).length;
    const notRecommended = scores.filter((s) => !s.passedToStageB).length;
    const avgScore =
      scores.length > 0
        ? scores.reduce((sum, s) => sum + s.compositeScore, 0) / scores.length
        : 0;

    return {
      totalAnalyzed: scores.length,
      recommended,
      notRecommended,
      avgScore: Math.round(avgScore),
    };
  }

  async getSymbolAnalysis(symbol: string, limit?: number) {
    const symbolRecord = await this.prisma.symbol.findUnique({
      where: { symbol },
    });

    if (!symbolRecord) {
      return [];
    }

    const scores = await this.prisma.stageAScore.findMany({
      where: { symbolId: symbolRecord.id },
      orderBy: { timestamp: 'desc' },
      take: limit || 10,
    });

    return scores.map((s) => ({
      compositeScore: s.compositeScore,
      technicalScore: s.technicalScore,
      eventScore: s.eventScore,
      passedToStageB: s.passedToStageB,
      indicators: s.indicators,
      triggers: s.triggers,
      timestamp: s.timestamp,
    }));
  }
}
