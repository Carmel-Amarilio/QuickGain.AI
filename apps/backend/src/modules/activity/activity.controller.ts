import { Controller, Get } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { ActivityService } from './activity.service';

@ApiTags('activity')
@Controller('activity')
export class ActivityController {
  constructor(private readonly activityService: ActivityService) {}

  @Get('recent')
  @ApiOperation({ summary: 'Get recent activity logs' })
  async getRecentActivity() {
    return this.activityService.getRecentActivity(50);
  }

  @Get('quotas')
  @ApiOperation({ summary: 'Get API quota usage' })
  async getApiQuotas() {
    return this.activityService.getApiQuotas();
  }

  @Get('data-freshness')
  @ApiOperation({ summary: 'Get scan session status and data freshness' })
  async getDataFreshness() {
    return this.activityService.getDataFreshness();
  }
}
