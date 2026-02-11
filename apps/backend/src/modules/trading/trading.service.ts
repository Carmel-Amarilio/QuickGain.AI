import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';

@Injectable()
export class TradingService {
  constructor(private prisma: PrismaService) {}

  async getPositions() {
    return this.prisma.position.findMany({
      include: {
        symbol: true,
      },
      orderBy: {
        openedAt: 'desc',
      },
    });
  }

  async getOrders(status?: string) {
    return this.prisma.order.findMany({
      where: status ? { status } : undefined,
      include: {
        symbol: true,
        fills: true,
      },
      orderBy: {
        createdAt: 'desc',
      },
      take: 100,
    });
  }

  async getTrades(days: number) {
    const since = new Date();
    since.setDate(since.getDate() - days);

    return this.prisma.trade.findMany({
      where: {
        exitTime: {
          gte: since,
        },
      },
      include: {
        symbol: true,
      },
      orderBy: {
        exitTime: 'desc',
      },
    });
  }
}
