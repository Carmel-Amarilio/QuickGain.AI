import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

export interface TradingConfig {
  max_open_positions: number;
  max_position_size_pct: number;
  max_total_exposure_pct: number;
  default_stop_loss_pct: number;
  default_take_profit_pct: number;
  max_daily_loss_pct: number;
  is_trading_paused: boolean;
}

const DEFAULT_CONFIG: TradingConfig = {
  max_open_positions: 5,
  max_position_size_pct: 15,
  max_total_exposure_pct: 60,
  default_stop_loss_pct: 2,
  default_take_profit_pct: 4,
  max_daily_loss_pct: 4,
  is_trading_paused: false,
};

export class SettingsService {
  /**
   * Get trading configuration
   */
  async getTradingConfig(): Promise<TradingConfig> {
    const settings = await prisma.settings.findUnique({
      where: { key: 'trading_config' },
    });

    if (!settings) {
      return DEFAULT_CONFIG;
    }

    return settings.value as TradingConfig;
  }

  /**
   * Update trading configuration
   */
  async updateTradingConfig(config: Partial<TradingConfig>): Promise<void> {
    const currentConfig = await this.getTradingConfig();
    const newConfig = { ...currentConfig, ...config };

    await prisma.settings.upsert({
      where: { key: 'trading_config' },
      update: { value: newConfig as any },
      create: {
        key: 'trading_config',
        value: newConfig as any,
      },
    });
  }

  /**
   * Pause trading (circuit breaker)
   */
  async pauseTrading(): Promise<void> {
    await this.updateTradingConfig({ is_trading_paused: true });
  }

  /**
   * Resume trading
   */
  async resumeTrading(): Promise<void> {
    await this.updateTradingConfig({ is_trading_paused: false });
  }
}
