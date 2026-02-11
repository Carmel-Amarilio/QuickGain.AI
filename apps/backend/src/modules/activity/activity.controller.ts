import { Controller, Get } from '@nestjs/common';
import { ActivityService } from './activity.service';

@Controller('activity')
export class ActivityController {
  constructor(private readonly activityService: ActivityService) {}

  @Get('recent')
  async getRecentActivity() {
    return this.activityService.getRecentActivity(50);
  }

  @Get('quotas')
  async getApiQuotas() {
    return this.activityService.getApiQuotas();
  }
}
