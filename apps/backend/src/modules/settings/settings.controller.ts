import { Controller, Get, Put, Body } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { SettingsService } from './settings.service';

// Temporary type definitions
type PipelineConfig = any;
type TradingConfig = any;

@ApiTags('settings')
@Controller('settings')
export class SettingsController {
  constructor(private settingsService: SettingsService) {}

  @Get()
  @ApiOperation({ summary: 'Get all settings' })
  async getAllSettings() {
    return this.settingsService.getAllSettings();
  }

  @Get('trading')
  @ApiOperation({ summary: 'Get trading configuration' })
  async getTradingConfig() {
    return this.settingsService.getTradingConfig();
  }

  @Put('trading')
  @ApiOperation({ summary: 'Update trading configuration' })
  async updateTradingConfig(@Body() config: Partial<TradingConfig>) {
    await this.settingsService.updateTradingConfig(config);
    return { success: true, config };
  }

  @Get('pipeline')
  @ApiOperation({ summary: 'Get pipeline configuration' })
  async getPipelineConfig() {
    return this.settingsService.getPipelineConfig();
  }

  @Put('pipeline')
  @ApiOperation({ summary: 'Update pipeline configuration' })
  async updatePipelineConfig(@Body() config: Partial<PipelineConfig>) {
    await this.settingsService.updatePipelineConfig(config);
    return { success: true, config };
  }

  @Put('pipeline/reset')
  @ApiOperation({ summary: 'Reset pipeline configuration to defaults' })
  async resetPipelineConfig() {
    await this.settingsService.resetPipelineConfig();
    return { success: true, message: 'Pipeline configuration reset to defaults' };
  }

  @Put('trading/pause')
  @ApiOperation({ summary: 'Pause trading' })
  async pauseTrading() {
    await this.settingsService.pauseTrading();
    return { success: true, message: 'Trading paused' };
  }

  @Put('trading/resume')
  @ApiOperation({ summary: 'Resume trading' })
  async resumeTrading() {
    await this.settingsService.resumeTrading();
    return { success: true, message: 'Trading resumed' };
  }
}
