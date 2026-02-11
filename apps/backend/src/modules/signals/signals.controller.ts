import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { SignalsService } from './signals.service';

@ApiTags('signals')
@Controller('signals')
export class SignalsController {
  constructor(private signalsService: SignalsService) {}

  @Get('candidates')
  @ApiOperation({ summary: 'Get candidate signals' })
  async getCandidates(@Query('hours') hours?: string) {
    const hoursInt = hours ? parseInt(hours) : 24;
    return this.signalsService.getCandidateSignals(hoursInt);
  }

  @Get('decisions')
  @ApiOperation({ summary: 'Get AI decisions' })
  async getDecisions(@Query('hours') hours?: string) {
    const hoursInt = hours ? parseInt(hours) : 24;
    return this.signalsService.getAgentDecisions(hoursInt);
  }
}
