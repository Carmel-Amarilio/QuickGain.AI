import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { TradingService } from './trading.service';

@ApiTags('trading')
@Controller('trading')
export class TradingController {
  constructor(private tradingService: TradingService) {}

  @Get('positions')
  @ApiOperation({ summary: 'Get open positions' })
  async getPositions() {
    return this.tradingService.getPositions();
  }

  @Get('orders')
  @ApiOperation({ summary: 'Get orders' })
  async getOrders(@Query('status') status?: string) {
    return this.tradingService.getOrders(status);
  }

  @Get('trades')
  @ApiOperation({ summary: 'Get closed trades' })
  async getTrades(@Query('days') days?: string) {
    const daysInt = days ? parseInt(days) : 7;
    return this.tradingService.getTrades(daysInt);
  }
}
