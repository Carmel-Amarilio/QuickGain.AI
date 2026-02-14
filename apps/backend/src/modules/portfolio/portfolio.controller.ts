import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { PortfolioService } from './portfolio.service';

@ApiTags('portfolio')
@Controller('portfolio')
export class PortfolioController {
  constructor(private portfolioService: PortfolioService) {}

  @Get()
  @ApiOperation({ summary: 'Get current portfolio summary' })
  async getPortfolio() {
    return this.portfolioService.getPortfolioSummary();
  }

  @Get('snapshots')
  @ApiOperation({ summary: 'Get portfolio snapshots over time' })
  async getSnapshots(@Query('days') days?: string) {
    const daysInt = days ? parseInt(days) : 30;
    return this.portfolioService.getSnapshots(daysInt);
  }

  @Get('metrics')
  @ApiOperation({ summary: 'Get performance metrics' })
  async getMetrics(@Query('days') days?: string) {
    const daysInt = days ? parseInt(days) : 30;
    return this.portfolioService.getPerformanceMetrics(daysInt);
  }

  @Get('summary')
  @ApiOperation({ summary: 'Get portfolio summary (cash, exposure, equity)' })
  async getSummary() {
    return this.portfolioService.getPortfolioSummary();
  }
}
