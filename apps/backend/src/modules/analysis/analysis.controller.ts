import { Controller, Get, Query, Param } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiQuery } from '@nestjs/swagger';
import { AnalysisService } from './analysis.service';

@ApiTags('analysis')
@Controller('analysis')
export class AnalysisController {
  constructor(private analysisService: AnalysisService) {}

  @Get('recent')
  @ApiOperation({ summary: 'Get recent analysis results' })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'showOnlyRecommended', required: false, type: Boolean })
  @ApiQuery({ name: 'showOnlyNotRecommended', required: false, type: Boolean })
  @ApiQuery({ name: 'minScore', required: false, type: Number })
  @ApiQuery({ name: 'symbol', required: false, type: String })
  async getRecentAnalysis(
    @Query('limit') limit?: string,
    @Query('showOnlyRecommended') showOnlyRecommended?: string,
    @Query('showOnlyNotRecommended') showOnlyNotRecommended?: string,
    @Query('minScore') minScore?: string,
    @Query('symbol') symbol?: string
  ) {
    return this.analysisService.getRecentAnalysis({
      limit: limit ? parseInt(limit) : undefined,
      showOnlyRecommended: showOnlyRecommended === 'true',
      showOnlyNotRecommended: showOnlyNotRecommended === 'true',
      minScore: minScore ? parseFloat(minScore) : undefined,
      symbol,
    });
  }

  @Get('summary')
  @ApiOperation({ summary: 'Get analysis summary statistics' })
  @ApiQuery({ name: 'hours', required: false, type: Number })
  async getSummary(@Query('hours') hours?: string) {
    return this.analysisService.getSummary(hours ? parseInt(hours) : undefined);
  }

  @Get('symbol/:symbol')
  @ApiOperation({ summary: 'Get detailed analysis for specific symbol' })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  async getSymbolAnalysis(
    @Param('symbol') symbol: string,
    @Query('limit') limit?: string
  ) {
    return this.analysisService.getSymbolAnalysis(
      symbol.toUpperCase(),
      limit ? parseInt(limit) : undefined
    );
  }

  @Get('not-recommended')
  @ApiOperation({ summary: 'Get stocks that were NOT recommended and why' })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  async getNotRecommended(@Query('limit') limit?: string) {
    const results = await this.analysisService.getRecentAnalysis({
      limit: limit ? parseInt(limit) : 50,
      showOnlyNotRecommended: true,
    });

    return results.map((r: any) => ({
      symbol: r.symbol,
      timestamp: r.timestamp,
      score: r.compositeScore,
      technicalScore: r.technicalScore,
      eventScore: r.eventScore,
      passedToAI: r.passedToStageB,
      reason: this.getNotRecommendedReason(r),
      indicators: r.indicators,
      triggers: r.triggers,
    }));
  }

  private getNotRecommendedReason(result: any): string {
    if (!result.passedToStageB) {
      const reasons: string[] = [];
      if (result.compositeScore < 60) {
        reasons.push(`Composite score too low: ${result.compositeScore}/100`);
      }
      if (result.technicalScore < 50) {
        reasons.push(`Weak technical indicators: ${result.technicalScore}/100`);
      }
      if (result.eventScore !== null && result.eventScore !== undefined && result.eventScore < 50) {
        reasons.push(`Insufficient catalyst events: ${result.eventScore}/100`);
      }
      return reasons.length > 0 ? reasons.join('; ') : `Score: ${result.compositeScore}/100 - Below threshold`;
    }
    return 'Passed initial screening';
  }
}
