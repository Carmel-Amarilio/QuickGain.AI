import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiQuery } from '@nestjs/swagger';
import { PrismaService } from '../../common/prisma/prisma.service';

@ApiTags('trades')
@Controller('trades')
export class TradesController {
  constructor(private prisma: PrismaService) {}

  @Get()
  @ApiOperation({ summary: 'Get closed trades history' })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  async getTrades(@Query('limit') limit?: string) {
    const limitInt = limit ? parseInt(limit) : 50;

    const trades = await this.prisma.trade.findMany({
      include: {
        symbol: {
          select: {
            symbol: true,
            name: true,
          },
        },
      },
      orderBy: {
        exitTime: 'desc',
      },
      take: limitInt,
    });

    return trades;
  }
}
