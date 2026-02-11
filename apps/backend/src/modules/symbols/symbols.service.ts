import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';

@Injectable()
export class SymbolsService {
  constructor(private prisma: PrismaService) {}

  async getActiveSymbols() {
    return this.prisma.symbol.findMany({
      where: {
        isActive: true,
      },
      orderBy: {
        symbol: 'asc',
      },
    });
  }

  async upsertSymbols(symbols: Array<{
    symbol: string;
    name: string;
    exchange: string;
    type: string;
    currency?: string;
  }>) {
    const results = await Promise.all(
      symbols.map((s) =>
        this.prisma.symbol.upsert({
          where: { symbol: s.symbol },
          update: {
            name: s.name,
            exchange: s.exchange,
            type: s.type,
            currency: s.currency || 'USD',
            isActive: true,
          },
          create: {
            symbol: s.symbol,
            name: s.name,
            exchange: s.exchange,
            type: s.type,
            currency: s.currency || 'USD',
            isActive: true,
          },
        })
      )
    );

    return {
      count: results.length,
      symbols: results,
    };
  }
}
