import { Controller, Get, Post, Param } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { UniverseService } from './universe.service';

@ApiTags('universe')
@Controller('universe')
export class UniverseController {
  constructor(private universeService: UniverseService) {}

  @Get('current')
  @ApiOperation({ summary: 'Get current universe snapshot' })
  async getCurrentUniverse() {
    return this.universeService.getCurrentUniverse();
  }

  @Post('rebuild')
  @ApiOperation({ summary: 'Trigger universe rebuild' })
  async rebuildUniverse() {
    const result = await this.universeService.rebuildUniverse();
    return { success: true, result };
  }

  @Get('hotness/latest')
  @ApiOperation({ summary: 'Get latest hotness scores' })
  async getLatestHotness() {
    return this.universeService.getLatestHotnessScores();
  }

  @Get('hotness/:symbol')
  @ApiOperation({ summary: 'Get hotness score for specific symbol' })
  async getSymbolHotness(@Param('symbol') symbol: string) {
    return this.universeService.getSymbolHotness(symbol);
  }

  @Get('pinned')
  @ApiOperation({ summary: 'Get all pinned symbols' })
  async getPinnedSymbols() {
    return this.universeService.getAllPinned();
  }

  @Post('pinned/sync')
  @ApiOperation({ summary: 'Sync pinned symbols with positions' })
  async syncPinnedSymbols() {
    const result = await this.universeService.syncPinnedSymbols();
    return { success: true, result };
  }

  @Get('pinned/stats')
  @ApiOperation({ summary: 'Get pinned symbols statistics' })
  async getPinnedStats() {
    return this.universeService.getPinnedStats();
  }

  @Post('scanner/scan')
  @ApiOperation({ summary: 'Trigger manual market scan' })
  async triggerScan() {
    const result = await this.universeService.scanMarket();
    return { success: true, result };
  }

  @Get('scanner/stats')
  @ApiOperation({ summary: 'Get scanner statistics' })
  async getScannerStats() {
    return this.universeService.getScannerStats();
  }

  @Get('scanner/recent')
  @ApiOperation({ summary: 'Get recent scan sessions' })
  async getRecentScans() {
    return this.universeService.getRecentScans();
  }

  @Get('rate-limits')
  @ApiOperation({ summary: 'Get all API rate limit statuses' })
  async getRateLimits() {
    return this.universeService.getRateLimitStatuses();
  }

  @Get('scanner/metrics')
  @ApiOperation({ summary: 'Get current scanner metrics (for dashboard)' })
  async getScannerMetrics() {
    return this.universeService.getScannerMetrics();
  }

  @Get('decisions/summary')
  @ApiOperation({ summary: 'Get AI decision summary for current cycle' })
  async getDecisionsSummary() {
    return this.universeService.getDecisionsSummary();
  }

  @Get('pinned/risk')
  @ApiOperation({ summary: 'Get pinned symbols risk overview' })
  async getPinnedRisk() {
    return this.universeService.getPinnedRiskOverview();
  }
}
