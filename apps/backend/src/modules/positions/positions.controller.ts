import { Controller, Get } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { PrismaService } from '../../common/prisma/prisma.service';

@ApiTags('positions')
@Controller('positions')
export class PositionsController {
  constructor(private prisma: PrismaService) {}

  @Get()
  @ApiOperation({ summary: 'Get all open positions with real-time prices' })
  async getPositions() {
    const positions = await this.prisma.position.findMany({
      include: {
        symbol: {
          select: {
            symbol: true,
            name: true,
          },
        },
      },
      orderBy: {
        openedAt: 'desc',
      },
    });

    return positions;
  }
}
