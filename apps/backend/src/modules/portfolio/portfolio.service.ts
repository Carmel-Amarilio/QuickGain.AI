import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';

@Injectable()
export class PortfolioService {
  constructor(private prisma: PrismaService) {}

  async getPortfolioSummary() {
    const positions = await this.prisma.position.findMany({
      include: { symbol: true },
    });

    const latestSnapshot = await this.prisma.portfolioSnapshot.findFirst({
      orderBy: { timestamp: 'desc' },
    });

    const totalValue = latestSnapshot?.equity || parseFloat(process.env.INITIAL_CAPITAL || '1000');
    const cash = latestSnapshot?.cash || totalValue;
    const exposure = latestSnapshot?.exposure || 0;

    return {
      totalValue,
      cash,
      exposure,
      exposurePct: (exposure / totalValue) * 100,
      openPositions: positions.length,
      positions: positions.map((p) => ({
        symbol: p.symbol.symbol,
        quantity: p.quantity,
        avgEntryPrice: p.avgEntryPrice,
        currentPrice: p.currentPrice,
        marketValue: p.marketValue,
        unrealizedPnL: p.unrealizedPnL,
        unrealizedPnLPct: p.unrealizedPnLPct,
      })),
    };
  }

  async getSnapshots(days: number) {
    const since = new Date();
    since.setDate(since.getDate() - days);

    return this.prisma.portfolioSnapshot.findMany({
      where: {
        timestamp: {
          gte: since,
        },
      },
      orderBy: {
        timestamp: 'asc',
      },
    });
  }

  async getPerformanceMetrics(days: number) {
    const since = new Date();
    since.setDate(since.getDate() - days);

    return this.prisma.performanceMetrics.findMany({
      where: {
        date: {
          gte: since,
        },
      },
      orderBy: {
        date: 'asc',
      },
    });
  }
}
